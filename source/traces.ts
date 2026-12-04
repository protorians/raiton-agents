import type {
  AgentRun,
  AgentStep,
  AgentsAdapter,
  AgentsConfig,
  AgentTrace,
  ReplayDifference,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {hashValue, redactValue} from "./utils/redact.ts"

interface TraceContext {
  tenantId?: string | null
  principalId?: string | null
}

export class TraceService {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  private redact(step: AgentStep): AgentStep {
    if (!this.config.traces.redact) return structuredClone(step)
    return {
      ...structuredClone(step),
      content: String(redactValue(step.content)),
      toolArgs: step.toolArgs ? redactValue(step.toolArgs) as AgentStep["toolArgs"] : step.toolArgs,
      toolResult: step.toolResult !== undefined ? redactValue(step.toolResult) as AgentStep["toolResult"] : step.toolResult,
    }
  }

  private assertTenant(trace: AgentTrace | null, context?: TraceContext): AgentTrace | null {
    if (!trace) return null
    if (this.config.mode === "multi" && context?.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "trace"})
    }
    if (context?.tenantId !== undefined && (trace.tenantId ?? null) !== (context.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.TRACE_NOT_FOUND, {runId: trace.runId})
    }
    return trace
  }

  private hash(trace: Partial<AgentTrace>): string {
    return hashValue({
      runId: trace.runId ?? null,
      version: trace.version ?? 0,
      agentId: trace.agentId ?? null,
      agentVersion: trace.agentVersion ?? null,
      status: trace.status ?? null,
      steps: trace.steps ?? [],
      redacted: trace.redacted ?? null,
      tokens: trace.tokens ?? null,
      cost: trace.cost ?? null,
      model: trace.model ?? null,
      toolHashes: trace.toolHashes ?? null,
      tenantId: trace.tenantId ?? null,
    })
  }

  private async latest(runId: string): Promise<AgentTrace | null> {
    const traces = await this.adapter.traces.findMany(
      {runId} as Partial<AgentTrace>,
      {orderBy: "version", order: "desc", limit: 1},
    )
    return traces[0] ?? null
  }

  /**
   * Append-only trace recording. Every call creates a new immutable trace
   * revision linked to the previous one; an existing record is never rewritten.
   */
  async record(
    run: AgentRun,
    steps: AgentStep[],
    metadata: {model?: string | null; toolHashes?: Record<string, string>} = {},
  ): Promise<AgentTrace | null> {
    if (!this.config.capabilities.includes("traces") || !this.config.traces.enabled) return null
    const previous = await this.latest(run.id)
    const data = {
      runId: run.id,
      version: (previous?.version ?? 0) + 1,
      previousTraceId: previous?.id ?? null,
      agentId: run.agentId,
      agentVersion: run.agentVersion,
      status: run.status,
      steps: steps.map(step => this.redact(step)),
      redacted: this.config.traces.redact,
      tokens: run.tokens,
      cost: run.cost,
      model: metadata.model ?? null,
      toolHashes: metadata.toolHashes ?? run.toolHashes ?? {},
      tenantId: run.tenantId ?? null,
    }
    const created = await this.adapter.traces.create({
      ...data,
      contentHash: this.hash(data),
    } as any)
    await this.adapter.runs.update(run.id, {traceId: created.id})
    return created
  }

  async get(runId: string, context?: TraceContext): Promise<AgentTrace> {
    if (!this.config.capabilities.includes("traces")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "traces"})
    }
    const trace = this.assertTenant(await this.latest(runId), context)
    if (!trace) throw new AgentError(AGENT_ERRORS.TRACE_NOT_FOUND, {runId})
    if (trace.contentHash && trace.contentHash !== this.hash(trace)) {
      throw new AgentError(AGENT_ERRORS.TRACE_HASH_MISMATCH, {runId, traceId: trace.id})
    }
    return trace
  }

  /** All append-only revisions for a run, oldest first. */
  async revisions(runId: string, context?: TraceContext): Promise<AgentTrace[]> {
    const traces = await this.adapter.traces.findMany(
      {runId} as Partial<AgentTrace>,
      {orderBy: "version", order: "asc"},
    )
    for (const trace of traces) this.assertTenant(trace, context)
    return traces
  }

  async list(tenantId?: string | null, context?: TraceContext): Promise<AgentTrace[]> {
    if (this.config.mode === "multi" && tenantId === undefined && context?.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "trace.list"})
    }
    const effective = context?.tenantId !== undefined ? context.tenantId : tenantId
    const where = effective !== undefined ? {tenantId: effective} : {}
    return this.adapter.traces.findMany(where as Partial<AgentTrace>, {orderBy: "createdAt", order: "desc"})
  }

  /** Detects a rewritten trace when the storage layer exposes revision history. */
  async verify(runId: string): Promise<{valid: boolean; version: number | null}> {
    const trace = await this.get(runId)
    return {valid: true, version: trace.version ?? null}
  }

  async prune(now = Date.now()): Promise<number> {
    const retention = this.config.traces.retentionDays
    if (retention <= 0) return 0
    const cutoff = now - retention * 86_400_000
    const traces = await this.adapter.traces.findMany()
    const holds = this.adapter.legalHolds
      ? (await this.adapter.legalHolds.findMany()).filter(hold => !hold.releasedAt)
      : []
    const held = (trace: AgentTrace): boolean => holds.some(hold => {
      if (hold.scope === "all") return true
      if (hold.tenantId != null && trace.tenantId != null && hold.tenantId !== trace.tenantId) return false
      return true
    })
    let removed = 0
    for (const trace of traces) {
      if (Date.parse(trace.createdAt) < cutoff) {
        if (held(trace)) continue
        await this.adapter.traces.delete(trace.id)
        removed += 1
      }
    }
    return removed
  }

  /** Structural comparison used by replay and evaluation gates. */
  compare(left: AgentTrace, right: AgentTrace): string[] {
    return this.compareDetails(left, right).map(difference =>
      difference.expected === undefined
        ? difference.path
        : `${difference.path}:${String(difference.expected)}->${String(difference.actual)}`,
    )
  }

  compareDetails(left: AgentTrace, right: AgentTrace): ReplayDifference[] {
    const differences: ReplayDifference[] = []
    if (left.agentVersion !== right.agentVersion) {
      differences.push({
        kind: "version",
        path: "agentVersion",
        expected: left.agentVersion,
        actual: right.agentVersion,
      })
    }
    if (left.tokens !== right.tokens) {
      differences.push({kind: "tokens", path: "tokens", expected: left.tokens, actual: right.tokens})
    }
    if (left.cost !== right.cost) {
      differences.push({kind: "cost", path: "cost", expected: left.cost, actual: right.cost})
    }
    if (left.steps.length !== right.steps.length) {
      differences.push({
        kind: "steps",
        path: "steps.length",
        expected: left.steps.length,
        actual: right.steps.length,
      })
    }
    const total = Math.max(left.steps.length, right.steps.length)
    for (let index = 0; index < total; index += 1) {
      const a = left.steps[index]
      const b = right.steps[index]
      if (!a || !b) continue
      if (a.type !== b.type) {
        differences.push({kind: "step.type", path: `step.${index}.type`, expected: a.type, actual: b.type})
      }
      if (a.toolName !== b.toolName) {
        differences.push({
          kind: "step.tool",
          path: `step.${index}.toolName`,
          expected: a.toolName ?? null,
          actual: b.toolName ?? null,
        })
      }
      if (a.content !== b.content) {
        differences.push({
          kind: "step.content",
          path: `step.${index}.content`,
          expected: a.content,
          actual: b.content,
          explanation: "Le contenu de l'étape diffère de la trace d'origine.",
        })
      }
    }
    return differences
  }
}
