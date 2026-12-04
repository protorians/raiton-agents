import {createHash, randomBytes} from "node:crypto"
import type {
  AlertRecord,
  MetricPoint,
  ObservabilityConfig,
  SpanContext,
} from "./types.ts"
import {hashValue, redactValue} from "./utils/redact.ts"

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/
const TRACE_ID = /^[0-9a-f]{32}$/
const SPAN_ID = /^[0-9a-f]{16}$/

export interface LogRecord {
  level: "debug" | "info" | "warn" | "error"
  event: string
  at: string
  fields: Record<string, unknown>
}

export interface ObservabilitySnapshot {
  enabled: boolean
  metrics: MetricPoint[]
  logs: LogRecord[]
  spans: number
  sampling: number
}

function hex(size: number): string {
  return randomBytes(size).toString("hex")
}

/** Opaque bucket: metrics never carry a raw tenant, principal or argument. */
export function tenantBucket(tenantId?: string | null): string {
  if (!tenantId) return "none"
  return `t-${createHash("sha256").update(tenantId).digest("hex").slice(0, 12)}`
}

export function parseTraceparent(value?: string | null): SpanContext | null {
  if (!value) return null
  const match = TRACEPARENT.exec(value.trim().toLowerCase())
  if (!match) return null
  const [, version, traceId, spanId, flags] = match
  if (version === "ff") return null
  if (traceId === "0".repeat(32) || spanId === "0".repeat(16)) return null
  return {
    traceId,
    spanId,
    parentSpanId: null,
    sampled: (parseInt(flags, 16) & 0x01) === 0x01,
    traceparent: `${version}-${traceId}-${spanId}-${flags}`,
  }
}

export function createSpan(traceparent?: string | null, sampleRate = 1): SpanContext {
  const parent = parseTraceparent(traceparent)
  const traceId = parent?.traceId ?? hex(16)
  const spanId = hex(8)
  const sampled = parent ? parent.sampled : (sampleRate >= 1 || (sampleRate > 0 && deterministicSample(traceId, sampleRate)))
  return {
    traceId,
    spanId,
    parentSpanId: parent?.spanId ?? null,
    sampled,
    traceparent: `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`,
  }
}

function deterministicSample(traceId: string, rate: number): boolean {
  const bucket = parseInt(traceId.slice(0, 8), 16) / 0xffffffff
  return bucket < rate
}

export class ObservabilityService {
  private readonly counters = new Map<string, MetricPoint>()
  private readonly histograms = new Map<string, MetricPoint>()
  private readonly gauges = new Map<string, MetricPoint>()
  private readonly records: LogRecord[] = []
  private spanCount = 0

  constructor(private readonly config: ObservabilityConfig) {}

  get enabled(): boolean {
    return this.config.enabled
  }

  private key(name: string, type: MetricPoint["type"], labels: Record<string, string>): string {
    const normalized = Object.fromEntries(Object.entries(labels).sort(([a], [b]) => a.localeCompare(b)))
    return `${type}:${name}:${JSON.stringify(normalized)}`
  }

  private boundedLabels(labels: Record<string, string>): Record<string, string> {
    const output: Record<string, string> = {}
    for (const [key, value] of Object.entries(labels)) {
      // OBS-003: forbid high-cardinality identity and free text labels.
      if (/(^tenantId$|^principalId$|^actorId$|^runId$|^traceId$|prompt|argument|content|email|name$)/i.test(key)) continue
      output[key] = String(value).slice(0, 64)
    }
    if (this.counters.size + this.histograms.size + this.gauges.size > this.config.maxLabelCardinality * 10) {
      return {cardinality: "overflow"}
    }
    return output
  }

  inc(name: string, labels: Record<string, string> = {}, amount = 1): void {
    if (!this.config.enabled) return
    const bounded = this.boundedLabels(labels)
    const key = this.key(name, "counter", bounded)
    const current = this.counters.get(key)
    this.counters.set(key, {
      name,
      type: "counter",
      value: (current?.value ?? 0) + amount,
      labels: bounded,
      at: new Date().toISOString(),
    })
  }

  observe(name: string, value: number, labels: Record<string, string> = {}): void {
    if (!this.config.enabled) return
    const bounded = this.boundedLabels(labels)
    const key = this.key(name, "histogram", bounded)
    const current = this.histograms.get(key)
    const count = current ? (current as MetricPoint & {count?: number}).count ?? 1 : 1
    this.histograms.set(key, {
      name,
      type: "histogram",
      value: current ? (current.value * count + value) / (count + 1) : value,
      labels: {...bounded, samples: String(count + 1)},
      at: new Date().toISOString(),
      ...( {count: count + 1} as any),
    } as MetricPoint)
  }

  gauge(name: string, value: number, labels: Record<string, string> = {}): void {
    if (!this.config.enabled) return
    const bounded = this.boundedLabels(labels)
    const key = this.key(name, "gauge", bounded)
    this.gauges.set(key, {name, type: "gauge", value, labels: bounded, at: new Date().toISOString()})
  }

  startSpan(name: string, incoming?: string | null): SpanContext & {name: string} {
    const context = createSpan(incoming, this.config.sampleRate)
    if (context.sampled) this.spanCount += 1
    if (this.config.enabled) {
      this.inc("agent.spans.started", {span: name})
    }
    return {...context, name}
  }

  endSpan(context: SpanContext & {name: string}, durationMs: number, status: "ok" | "error" = "ok"): void {
    this.observe("agent.span.duration_ms", durationMs, {span: context.name, status})
    this.inc("agent.spans.ended", {span: context.name, status})
  }

  log(level: LogRecord["level"], event: string, fields: Record<string, unknown> = {}): LogRecord {
    const allowed: Record<string, unknown> = {}
    if (this.config.enabled) {
      for (const [key, value] of Object.entries(fields)) {
        if (!this.config.logFields.includes(key)) continue
        allowed[key] = redactValue(value)
      }
    }
    const record: LogRecord = {level, event, at: new Date().toISOString(), fields: allowed}
    if (this.config.enabled) {
      this.records.push(record)
      if (this.records.length > 1_000) this.records.splice(0, this.records.length - 1_000)
    }
    return record
  }

  alerts(input: {failureRate: number; cost: number; expiredApprovals: number; activeKillSwitches: number}): AlertRecord[] {
    const rules: Array<[string, number, number, string, string]> = [
      ["failure_rate", input.failureRate, this.config.alerts.failureRate, "Le taux d'échec dépasse le seuil.", "Inspecter les runs en échec et vérifier les fournisseurs."],
      ["cost", input.cost, this.config.alerts.cost, "Le coût cumulé dépasse le seuil.", "Réduire le budget ou enquêter sur la consommation."],
      ["expired_approvals", input.expiredApprovals, this.config.alerts.expiredApprovals, "Trop d'approbations ont expiré.", "Traiter la file d'approbation ou relever le TTL."],
      ["active_kill_switches", input.activeKillSwitches, this.config.alerts.activeKillSwitches, "Des kill switches sont actifs.", "Vérifier l'incident puis réactiver explicitement."],
    ]
    return rules.map(([name, value, threshold, message, remediation]) => ({
      name,
      status: value >= threshold ? "firing" : "ok",
      value,
      threshold,
      message,
      remediation,
    }))
  }

  snapshot(): ObservabilitySnapshot {
    return {
      enabled: this.config.enabled,
      metrics: [
        ...[...this.counters.values()],
        ...[...this.histograms.values()],
        ...[...this.gauges.values()],
      ].map(metric => ({...metric, value: Math.round(metric.value * 1_000) / 1_000})),
      logs: [...this.records],
      spans: this.spanCount,
      sampling: this.config.sampleRate,
    }
  }

  reset(): void {
    this.counters.clear()
    this.histograms.clear()
    this.gauges.clear()
    this.records.splice(0)
    this.spanCount = 0
  }
}
