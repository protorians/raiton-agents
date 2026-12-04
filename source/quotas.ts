import type {AgentsConfig} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import type {AuditService} from "./audit.ts"
import {tenantBucket} from "./observability.ts"

interface Bucket {
  count: number
  windowStart: number
}

export interface QuotaLease {
  release(): void
}

export interface QuotaSnapshot {
  active: number
  maxConcurrency: number
  tenants: Record<string, {active: number; limit: number}>
  agents: Record<string, {active: number; limit: number}>
  rates: Record<string, {used: number; limit: number}>
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Per-tenant/agent/tool quotas, global concurrency and backpressure. A refusal
 * carries the saturated dimension and never degrades silently (NFR-018).
 */
export class QuotaService {
  private active = 0
  private readonly tenantActive = new Map<string, number>()
  private readonly agentActive = new Map<string, number>()
  private readonly buckets = new Map<string, Bucket>()

  constructor(
    private readonly config: AgentsConfig,
    private readonly options: {now?: () => number; audit?: AuditService} = {},
  ) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private limit(dimension: string): number {
    switch (dimension) {
      case "tenant": return this.config.quotas.tenantPerMinute
      case "agent": return this.config.quotas.agentPerMinute
      case "tool": return this.config.quotas.toolPerMinute
      default: return Number.MAX_SAFE_INTEGER
    }
  }

  private consume(dimension: string, key: string): {allowed: boolean; retryAt: number} {
    if (!this.config.quotas.enabled) return {allowed: true, retryAt: 0}
    const limit = this.limit(dimension)
    const now = this.now()
    const id = `${dimension}:${key}`
    const bucket = this.buckets.get(id)
    if (!bucket || now - bucket.windowStart >= 60_000) {
      this.buckets.set(id, {count: 1, windowStart: now})
      return {allowed: true, retryAt: now + 60_000}
    }
    if (bucket.count >= limit) return {allowed: false, retryAt: bucket.windowStart + 60_000}
    bucket.count += 1
    return {allowed: true, retryAt: bucket.windowStart + 60_000}
  }

  private async refuse(dimension: string, key: string, limit: number, retryAt: number): Promise<never> {
    await this.options.audit?.safeAppend({
      action: "quota.refused",
      subjectType: "quota",
      subjectId: `${dimension}:${tenantBucket(key)}`,
      outcome: "refused",
      metadata: {dimension, limit, retryAt},
    })
    throw new AgentError(AGENT_ERRORS.SANDBOX_LIMIT, {
      dimension,
      limit,
      retryAt: new Date(retryAt).toISOString(),
      quota: true,
    })
  }

  private async waitForCapacity(check: () => boolean): Promise<boolean> {
    if (this.config.quotas.backpressure !== "queue") return false
    const deadline = this.now() + this.config.quotas.queueTimeoutMs
    while (this.now() < deadline) {
      if (check()) return true
      await wait(Math.min(25, Math.max(1, deadline - this.now())))
    }
    return check()
  }

  async acquireRun(input: {tenantId?: string | null; agentId: string}): Promise<QuotaLease> {
    if (!this.config.quotas.enabled) return {release: () => {}}
    const tenant = input.tenantId ?? "none"
    const agent = input.agentId
    for (const [dimension, key] of [["tenant", tenant], ["agent", agent]] as const) {
      const outcome = this.consume(dimension, key)
      if (!outcome.allowed) await this.refuse(dimension, key, this.limit(dimension), outcome.retryAt)
    }

    const capacity = (): boolean =>
      this.active < this.config.sandbox.maxConcurrency
      && (this.tenantActive.get(tenant) ?? 0) < this.config.quotas.maxConcurrentPerTenant
      && (this.agentActive.get(agent) ?? 0) < this.config.quotas.maxConcurrentPerAgent

    if (!capacity()) {
      const acquired = await this.waitForCapacity(capacity)
      if (!acquired) {
        const dimension = this.active >= this.config.sandbox.maxConcurrency
          ? "concurrency"
          : (this.tenantActive.get(tenant) ?? 0) >= this.config.quotas.maxConcurrentPerTenant
            ? "tenant-concurrency"
            : "agent-concurrency"
        await this.refuse(dimension, dimension === "tenant-concurrency" ? tenant : agent, this.config.sandbox.maxConcurrency, this.now() + this.config.quotas.queueTimeoutMs)
      }
    }

    this.active += 1
    this.tenantActive.set(tenant, (this.tenantActive.get(tenant) ?? 0) + 1)
    this.agentActive.set(agent, (this.agentActive.get(agent) ?? 0) + 1)
    let released = false
    return {
      release: () => {
        if (released) return
        released = true
        this.active = Math.max(0, this.active - 1)
        this.tenantActive.set(tenant, Math.max(0, (this.tenantActive.get(tenant) ?? 0) - 1))
        this.agentActive.set(agent, Math.max(0, (this.agentActive.get(agent) ?? 0) - 1))
      },
    }
  }

  async acquireTool(input: {tenantId?: string | null; toolName: string}): Promise<void> {
    const outcome = this.consume("tool", input.toolName)
    if (!outcome.allowed) await this.refuse("tool", input.toolName, this.limit("tool"), outcome.retryAt)
    if (input.tenantId) {
      const tenant = this.consume("tenant", input.tenantId)
      if (!tenant.allowed) await this.refuse("tenant", input.tenantId, this.limit("tenant"), tenant.retryAt)
    }
  }

  snapshot(): QuotaSnapshot {
    const rates: QuotaSnapshot["rates"] = {}
    for (const [id, bucket] of this.buckets) {
      const [dimension, ...rest] = id.split(":")
      const key = rest.join(":")
      const bucketKey = `${dimension}:${tenantBucket(key)}`
      rates[bucketKey] = {used: bucket.count, limit: this.limit(dimension)}
    }
    return {
      active: this.active,
      maxConcurrency: this.config.sandbox.maxConcurrency,
      tenants: Object.fromEntries([...this.tenantActive].map(([tenant, active]) => [
        tenantBucket(tenant),
        {active, limit: this.config.quotas.maxConcurrentPerTenant},
      ])),
      agents: Object.fromEntries([...this.agentActive].map(([agent, active]) => [
        agent,
        {active, limit: this.config.quotas.maxConcurrentPerAgent},
      ])),
      rates,
    }
  }

  reset(): void {
    this.active = 0
    this.tenantActive.clear()
    this.agentActive.clear()
    this.buckets.clear()
  }
}
