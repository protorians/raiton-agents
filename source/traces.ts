import type {
  AgentRun,
  AgentStep,
  AgentsAdapter,
  AgentsConfig,
  AgentTrace,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {redactValue} from "./utils/redact.ts"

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

  async record(run: AgentRun, steps: AgentStep[]): Promise<AgentTrace | null> {
    if (!this.config.capabilities.includes("traces") || !this.config.traces.enabled) return null
    const data = {
      runId: run.id,
      agentId: run.agentId,
      agentVersion: run.agentVersion,
      status: run.status,
      steps: steps.map(step => this.redact(step)),
      redacted: this.config.traces.redact,
      tokens: run.tokens,
      cost: run.cost,
      tenantId: run.tenantId ?? null,
    }
    const existing = await this.adapter.traces.findOne({runId: run.id})
    if (existing) {
      return this.adapter.traces.update(existing.id, data as Partial<AgentTrace>)
    }
    return this.adapter.traces.create(data as any)
  }

  async get(runId: string): Promise<AgentTrace> {
    if (!this.config.capabilities.includes("traces")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "traces"})
    }
    const trace = await this.adapter.traces.findOne({runId})
    if (!trace) throw new AgentError(AGENT_ERRORS.TRACE_NOT_FOUND, {runId})
    return trace
  }

  async list(tenantId?: string | null): Promise<AgentTrace[]> {
    const where = tenantId !== undefined ? {tenantId} : {}
    return this.adapter.traces.findMany(where as Partial<AgentTrace>, {orderBy: "createdAt", order: "desc"})
  }

  async prune(now = Date.now()): Promise<number> {
    const retention = this.config.traces.retentionDays
    if (retention <= 0) return 0
    const cutoff = now - retention * 86_400_000
    const traces = await this.adapter.traces.findMany()
    let removed = 0
    for (const trace of traces) {
      if (Date.parse(trace.createdAt) < cutoff) {
        await this.adapter.traces.delete(trace.id)
        removed += 1
      }
    }
    return removed
  }

  /** Structural comparison used by replay and evaluation gates. */
  compare(left: AgentTrace, right: AgentTrace): string[] {
    const differences: string[] = []
    if (left.agentVersion !== right.agentVersion) {
      differences.push(`version:${left.agentVersion}->${right.agentVersion}`)
    }
    if (left.steps.length !== right.steps.length) {
      differences.push(`steps:${left.steps.length}->${right.steps.length}`)
    }
    const total = Math.max(left.steps.length, right.steps.length)
    for (let index = 0; index < total; index += 1) {
      const a = left.steps[index]
      const b = right.steps[index]
      if (!a || !b) continue
      if (a.type !== b.type) differences.push(`step.${index}.type:${a.type}->${b.type}`)
      if (a.toolName !== b.toolName) differences.push(`step.${index}.tool:${a.toolName ?? "-"}->${b.toolName ?? "-"}`)
      if (a.content !== b.content) differences.push(`step.${index}.content`)
    }
    return differences
  }
}
