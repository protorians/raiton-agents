import type {
  AgentBudget,
  AgentContext,
  AgentDefinition,
  AgentHandoff,
  AgentRun,
  AgentRunOptions,
  AgentRunResult,
  AgentsAdapter,
  AgentsConfig,
  HandoffBudgetMode,
  HandoffFailureOwner,
  JsonObject,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import type {AgentRegistry} from "./registry.ts"
import type {TraceService} from "./traces.ts"
import type {AgentEventPublisher} from "./events.ts"
import {AGENT_EVENTS} from "./events.ts"

export interface HandoffRequest {
  parentRunId: string
  target: string
  goal?: string
  input?: JsonObject
  budget?: AgentBudget
  budgetMode?: HandoffBudgetMode
  failureOwner?: HandoffFailureOwner
  context?: AgentContext
}

export interface HandoffOutcome {
  handoff: AgentHandoff
  child: AgentRunResult
  failureOwner: HandoffFailureOwner
}

export interface HandoffDependencies {
  adapter: AgentsAdapter
  config: AgentsConfig
  registry: AgentRegistry
  traces: TraceService
  events: AgentEventPublisher
  run: (agent: AgentDefinition, options: AgentRunOptions) => Promise<AgentRunResult>
  now?: () => number
}

function budgetLimit(value: number | undefined): number {
  return value === undefined ? Number.POSITIVE_INFINITY : value
}

function minBudget(left: AgentBudget, right: AgentBudget): AgentBudget {
  const output: AgentBudget = {}
  if (left.maxSteps !== undefined || right.maxSteps !== undefined) {
    output.maxSteps = Math.min(budgetLimit(left.maxSteps), budgetLimit(right.maxSteps))
  }
  if (left.maxToolCalls !== undefined || right.maxToolCalls !== undefined) {
    output.maxToolCalls = Math.min(budgetLimit(left.maxToolCalls), budgetLimit(right.maxToolCalls))
  }
  if (left.maxTokens !== undefined || right.maxTokens !== undefined) {
    output.maxTokens = Math.max(0, Math.min(budgetLimit(left.maxTokens), budgetLimit(right.maxTokens)))
  }
  if (left.maxCost !== undefined || right.maxCost !== undefined) {
    output.maxCost = Math.max(0, Math.min(budgetLimit(left.maxCost), budgetLimit(right.maxCost)))
  }
  const timeout = Math.min(budgetLimit(left.timeoutMs), budgetLimit(right.timeoutMs))
  if (Number.isFinite(timeout)) output.timeoutMs = timeout
  if (left.currency ?? right.currency) output.currency = left.currency ?? right.currency
  return output
}

/**
 * Multi-agent handoff with bounded depth, cycle detection, explicit budget
 * transfer and parent/child trace linkage. The service never owns a second
 * runtime: it delegates execution to the configured AgentRunner.
 */
export class HandoffService {
  private readonly now: () => number

  constructor(private readonly deps: HandoffDependencies) {
    this.now = deps.now ?? (() => Date.now())
  }

  private assertEnabled(): void {
    if (!this.deps.config.capabilities.includes("handoff")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "handoff"})
    }
  }

  private async parentRun(runId: string): Promise<AgentRun> {
    const run = await this.deps.adapter.runs.findById(runId)
    if (!run) throw new AgentError(AGENT_ERRORS.RUN_NOT_FOUND, {runId})
    return run
  }

  private async parentAgent(run: AgentRun): Promise<AgentDefinition> {
    return this.deps.registry.get(run.agentId, run.agentVersion)
  }

  private remainingBudget(parent: AgentRun, agent: AgentDefinition): AgentBudget {
    const usedTokens = parent.tokens + (parent.handoffTokens ?? 0)
    const usedCost = parent.cost + (parent.handoffCost ?? 0)
    // The effective limits captured at run start are authoritative: a caller
    // may have granted less than the agent's declared budget. Falling back to
    // the definition would silently duplicate budget on handoff.
    const limits = parent.limits
    const maxTokens = limits?.maxTokens ?? agent.budget.maxTokens
    const maxCost = limits?.maxCost ?? agent.budget.maxCost
    return {
      maxSteps: Math.max(0, limits?.maxSteps ?? agent.budget.maxSteps ?? agent.planning.maxSteps),
      maxToolCalls: Math.max(0, limits?.maxToolCalls ?? agent.budget.maxToolCalls ?? agent.planning.maxToolCalls),
      maxTokens: maxTokens === undefined ? undefined : Math.max(0, maxTokens - usedTokens),
      maxCost: maxCost === undefined ? undefined : Math.max(0, maxCost - usedCost),
      timeoutMs: limits?.timeoutMs ?? agent.budget.timeoutMs ?? agent.planning.timeoutMs,
      currency: agent.budget.currency ?? parent.currency,
    }
  }

  private targetAllowed(target: AgentDefinition): boolean {
    const allowed = this.deps.config.handoff.allowedTargets
    if (allowed.length === 0) return true
    return allowed.includes(target.name) || allowed.includes(target.id) || allowed.includes("*")
  }

  private async appendHandoffStep(parent: AgentRun, content: string, childRunId: string, tenantId?: string | null): Promise<void> {
    const index = parent.stepCount
    await this.deps.adapter.steps.create({
      runId: parent.id,
      index,
      type: "handoff",
      content,
      toolName: null,
      toolArgs: {targetRunId: childRunId} as JsonObject,
      toolResult: {childRunId} as JsonObject,
      decision: null,
      durationMs: 0,
      tokens: 0,
      cost: 0,
      tenantId: tenantId ?? parent.tenantId ?? null,
    } as any)
    await this.deps.adapter.runs.update(parent.id, {stepCount: index + 1})
    const steps = await this.deps.adapter.steps.findMany({runId: parent.id}, {orderBy: "index", order: "asc"})
    const updated = await this.deps.adapter.runs.findById(parent.id)
    if (updated) await this.deps.traces.record(updated, steps)
  }

  async run(request: HandoffRequest): Promise<HandoffOutcome> {
    this.assertEnabled()
    const parent = await this.parentRun(request.parentRunId)
    if (request.context?.tenantId !== undefined && (parent.tenantId ?? null) !== (request.context.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.RUN_NOT_FOUND, {runId: request.parentRunId})
    }
    const parentAgent = await this.parentAgent(parent)
    const target = await this.deps.registry.requireRunnable(request.target, parent.tenantId ?? null)
    if (target.tenantId && parent.tenantId && target.tenantId !== parent.tenantId) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_INVALID, {
        target: target.name,
        reason: "tenant",
      })
    }
    if (!this.targetAllowed(target)) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_INVALID, {
        target: target.name,
        allowedTargets: this.deps.config.handoff.allowedTargets,
      })
    }

    const depth = (parent.handoffDepth ?? 0) + 1
    const maxDepth = this.deps.config.handoff.maxDepth
    if (depth > maxDepth) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_DEPTH_EXCEEDED, {depth, maxDepth, parentRunId: parent.id})
    }

    const ancestry = [...(parent.ancestry ?? [parent.agentId])]
    if (ancestry.includes(target.id) || target.id === parent.agentId) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_CYCLE_DETECTED, {
        ancestry,
        target: target.name,
      })
    }

    const budgetMode = request.budgetMode ?? this.deps.config.handoff.budgetMode
    if (!["transfer", "share"].includes(budgetMode)) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_INVALID, {field: "budgetMode", value: budgetMode})
    }
    const failureOwner = request.failureOwner ?? this.deps.config.handoff.failureOwner
    if (!["parent", "child"].includes(failureOwner)) {
      throw new AgentError(AGENT_ERRORS.HANDOFF_INVALID, {field: "failureOwner", value: failureOwner})
    }
    const parentRemaining = this.remainingBudget(parent, parentAgent)
    const requested = minBudget(
      {...target.budget, ...(request.budget ?? {})},
      parentRemaining,
    )

    if (budgetMode === "transfer") {
      if (requested.maxTokens === 0 || requested.maxCost === 0) {
        throw new AgentError(AGENT_ERRORS.BUDGET_RESERVATION_FAILED, {
          parentRunId: parent.id,
          maxTokens: requested.maxTokens,
          maxCost: requested.maxCost,
        })
      }
      await this.deps.adapter.runs.update(parent.id, {
        handoffTokens: (parent.handoffTokens ?? 0) + (requested.maxTokens ?? 0),
        handoffCost: (parent.handoffCost ?? 0) + (requested.maxCost ?? 0),
      })
    }

    const context: AgentContext = request.context ?? {
      principalId: parent.principalId,
      actorId: parent.actorId,
      tenantId: parent.tenantId,
      correlationId: parent.correlationId,
      scopes: [],
    }

    let child: AgentRunResult
    try {
      child = await this.deps.run(target, {
        goal: request.goal ?? parent.goal,
        input: request.input ?? (parent.input as JsonObject),
        principalId: context.principalId,
        actorId: context.actorId,
        tenantId: context.tenantId,
        correlationId: context.correlationId,
        scopes: context.scopes,
        budget: requested,
        parentRunId: parent.id,
        rootRunId: parent.rootRunId ?? parent.id,
        handoffDepth: depth,
        ancestry: [...ancestry, target.id],
      })
    } catch (error) {
      if (budgetMode === "transfer") {
        await this.deps.adapter.runs.update(parent.id, {
          handoffTokens: parent.handoffTokens ?? 0,
          handoffCost: parent.handoffCost ?? 0,
        })
      }
      throw error
    }

    if (budgetMode === "transfer") {
      const latest = await this.deps.adapter.runs.findById(parent.id)
      await this.deps.adapter.runs.update(parent.id, {
        handoffTokens: Math.max(0, (latest?.handoffTokens ?? 0) - (requested.maxTokens ?? 0) + child.run.tokens),
        handoffCost: Math.max(0, (latest?.handoffCost ?? 0) - (requested.maxCost ?? 0) + child.run.cost),
      })
    }

    const status = child.run.status === "completed"
      ? "completed"
      : child.run.status === "cancelled"
        ? "cancelled"
        : child.run.status === "budget_exhausted"
          ? "budget_exhausted"
          : "failed"

    const handoff = await this.deps.adapter.handoffs.create({
      parentRunId: parent.id,
      childRunId: child.run.id,
      parentAgentId: parentAgent.id,
      parentAgentVersion: parentAgent.version,
      targetAgentId: target.id,
      targetAgentVersion: child.run.agentVersion,
      depth,
      budgetMode,
      budget: requested,
      failureOwner,
      status,
      result: child.result ?? null,
      error: child.run.error ?? null,
      tenantId: parent.tenantId ?? null,
    } as any)

    await this.appendHandoffStep(
      await this.parentRun(parent.id),
      `Handoff vers ${target.name} (run ${child.run.id}, profondeur ${depth})`,
      child.run.id,
      parent.tenantId,
    )

    await this.deps.events.publish(
      status === "completed" ? AGENT_EVENTS.AgentHandoffCompleted : AGENT_EVENTS.AgentHandoffFailed,
      {
        parentRunId: parent.id,
        childRunId: child.run.id,
        target: target.name,
        depth,
        status,
        failureOwner,
      },
      {tenantId: parent.tenantId, actorId: parent.actorId, correlationId: parent.correlationId},
    )

    return {handoff, child, failureOwner}
  }

  async list(filter: {parentRunId?: string; tenantId?: string | null; limit?: number} = {}): Promise<AgentHandoff[]> {
    const where: Partial<AgentHandoff> = {}
    if (filter.parentRunId) where.parentRunId = filter.parentRunId
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    return this.deps.adapter.handoffs.findMany(where, {
      orderBy: "createdAt",
      order: "desc",
      limit: filter.limit ?? 50,
    })
  }

  async get(id: string): Promise<AgentHandoff> {
    const handoff = await this.deps.adapter.handoffs.findById(id)
    if (!handoff) throw new AgentError(AGENT_ERRORS.HANDOFF_INVALID, {handoffId: id})
    return handoff
  }
}
