import type {
  AgentBudget,
  AgentContext,
  AgentDefinition,
  AgentModel,
  AgentModelMessage,
  AgentModelResponse,
  AgentReplay,
  AgentRun,
  AgentRunOptions,
  AgentRunResult,
  AgentRunStatus,
  AgentStep,
  AgentTrace,
  AgentsAdapter,
  AgentsConfig,
  ApprovalDecision,
  ApprovalRequest,
  JsonObject,
  JsonValue,
  ToolContext,
  ToolDefinition,
} from "./types.ts"
import {AGENT_ERRORS, AgentError, errorFor, isAgentError} from "./errors.ts"
import {AgentRegistry} from "./registry.ts"
import {ToolRegistry} from "./tools.ts"
import {AgentMemory} from "./memory.ts"
import {ApprovalService} from "./approvals.ts"
import {IdentityService, SandboxService} from "./identity.ts"
import {TraceService} from "./traces.ts"
import {AgentEventPublisher, AGENT_EVENTS} from "./events.ts"
import {FakeAgentModel} from "./models.ts"
import {withTimeout, TimeoutError} from "./utils/async.ts"

export interface AgentRunnerDependencies {
  adapter: AgentsAdapter
  config: AgentsConfig
  registry: AgentRegistry
  tools: ToolRegistry
  memory: AgentMemory
  approvals: ApprovalService
  identity: IdentityService
  sandbox: SandboxService
  traces: TraceService
  events: AgentEventPublisher
  model?: AgentModel
  now?: () => number
}

interface RunLimits {
  maxSteps: number
  maxToolCalls: number
  timeoutMs: number
  maxTokens?: number
  maxCost?: number
}

interface RunState {
  run: AgentRun
  steps: AgentStep[]
  tokens: number
  cost: number
  stepCount: number
  toolCallCount: number
}

interface StepInput {
  type: AgentStep["type"]
  content: string
  toolName?: string | null
  toolArgs?: JsonObject | null
  toolResult?: JsonValue
  decision?: AgentStep["decision"]
  durationMs?: number
}

const TERMINAL: AgentRunStatus[] = ["completed", "failed", "cancelled", "budget_exhausted"]

function toJsonValue(value: unknown): JsonValue {
  try {
    return JSON.parse(JSON.stringify(value ?? null))
  } catch {
    return String(value)
  }
}

function stringify(value: unknown, max = 8_000): string {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? String(value))
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export class AgentRunner {
  readonly model: AgentModel
  private readonly now: () => number

  constructor(private readonly deps: AgentRunnerDependencies) {
    this.model = deps.model ?? new FakeAgentModel()
    this.now = deps.now ?? (() => Date.now())
  }

  private iso(ms = this.now()): string {
    return new Date(ms).toISOString()
  }

  private limits(agent: AgentDefinition, budget?: AgentBudget): RunLimits {
    const merged: AgentBudget = {...agent.budget, ...(budget ?? {})}
    return {
      maxSteps: Math.max(1, Math.min(agent.planning.maxSteps, merged.maxSteps ?? agent.planning.maxSteps)),
      maxToolCalls: Math.max(0, Math.min(agent.planning.maxToolCalls, merged.maxToolCalls ?? agent.planning.maxToolCalls)),
      timeoutMs: merged.timeoutMs ?? agent.planning.timeoutMs,
      maxTokens: merged.maxTokens,
      maxCost: merged.maxCost,
    }
  }

  private remaining(state: RunState, limits: RunLimits): number {
    const elapsed = this.now() - Date.parse(state.run.startedAt)
    return Math.max(0, limits.timeoutMs - elapsed)
  }

  private context(options: AgentRunOptions): AgentContext {
    return {
      principalId: options.principalId ?? null,
      actorId: options.actorId ?? null,
      tenantId: options.tenantId ?? null,
      correlationId: options.correlationId ?? null,
      scopes: options.scopes ?? [],
    }
  }

  private async effectiveScopes(agent: AgentDefinition, context: AgentContext): Promise<string[]> {
    const identity = await this.deps.identity.find(agent.id, context.principalId, context.tenantId)
    return Array.from(new Set([...(agent.scopes ?? []), ...(context.scopes ?? []), ...(identity?.scopes ?? [])]))
  }

  async run(agentOrName: AgentDefinition | string, options: AgentRunOptions): Promise<AgentRunResult> {
    const agent = typeof agentOrName === "string"
      ? await this.deps.registry.requireRunnable(agentOrName)
      : agentOrName
    if (agent.status === "retired") throw new AgentError(AGENT_ERRORS.AGENT_RETIRED, {agent: agent.name})
    if (!options.goal || !options.goal.trim()) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "goal"})
    }
    const context = this.context(options)
    await this.deps.identity.assertCanRun(agent, context)
    this.deps.sandbox.assertOperational([context.tenantId, context.actorId, agent.id, agent.name])

    if (options.idempotencyKey) {
      const existing = await this.deps.adapter.runs.findOne({
        agentId: agent.id,
        idempotencyKey: options.idempotencyKey,
      } as Partial<AgentRun>)
      if (existing) {
        if (existing.goal !== options.goal || JSON.stringify(existing.input) !== JSON.stringify(options.input ?? {})) {
          throw new AgentError(AGENT_ERRORS.IDEMPOTENCY_CONFLICT, {idempotencyKey: options.idempotencyKey})
        }
        return this.result(existing)
      }
    }

    const scopes = await this.effectiveScopes(agent, context)
    const startedAt = this.iso()
    const run = await this.deps.adapter.runs.create({
      agentId: agent.id,
      agentName: agent.name,
      agentVersion: agent.version,
      goal: options.goal,
      input: options.input ?? {},
      status: "running",
      result: null,
      error: null,
      errorCode: null,
      tokens: 0,
      cost: 0,
      currency: agent.budget.currency ?? this.deps.config.budget.currency,
      stepCount: 0,
      toolCallCount: 0,
      principalId: context.principalId ?? null,
      actorId: context.actorId ?? null,
      tenantId: context.tenantId ?? null,
      correlationId: context.correlationId ?? null,
      traceId: "",
      idempotencyKey: options.idempotencyKey ?? null,
      startedAt,
      endedAt: null,
    } as any)
    await this.deps.adapter.runs.update(run.id, {traceId: run.id})
    run.traceId = run.id
    await this.deps.events.publish(AGENT_EVENTS.AgentRunStarted, {
      runId: run.id,
      agentId: agent.id,
      agentVersion: agent.version,
    }, {tenantId: context.tenantId, actorId: context.actorId, correlationId: context.correlationId})

    const state: RunState = {run, steps: [], tokens: 0, cost: 0, stepCount: 0, toolCallCount: 0}
    const memory = await this.memoryContext(agent, context)
    const messages: AgentModelMessage[] = [
      {role: "system", content: this.systemPrompt(agent, memory)},
      {role: "user", content: this.userPrompt(options.goal, options.input)},
    ]
    const model = options.model ?? this.model
    return this.loop(agent, state, context, scopes, this.limits(agent, options.budget), messages, model)
  }

  private systemPrompt(agent: AgentDefinition, memory: string): string {
    const parts = [agent.instructions]
    if (memory) parts.push(`Mémoire pertinente:\n${memory}`)
    parts.push("Tu dois utiliser uniquement les outils autorisés. Termine par une réponse finale explicite.")
    return parts.join("\n\n")
  }

  private userPrompt(goal: string, input?: JsonObject): string {
    if (!input || Object.keys(input).length === 0) return goal
    return `${goal}\n\nEntrée structurée:\n${JSON.stringify(input, null, 2)}`
  }

  private async memoryContext(agent: AgentDefinition, context: AgentContext): Promise<string> {
    if (!agent.memory.conversation) return ""
    try {
      return await this.deps.memory.context(agent.id, {
        tenantId: context.tenantId,
        principalId: context.principalId,
        limit: 10,
      })
    } catch {
      return ""
    }
  }

  private async addStep(state: RunState, input: StepInput, tokens = 0, cost = 0): Promise<AgentStep> {
    const index = state.stepCount
    const step = await this.deps.adapter.steps.create({
      runId: state.run.id,
      index,
      type: input.type,
      content: input.content,
      toolName: input.toolName ?? null,
      toolArgs: input.toolArgs ?? null,
      toolResult: input.toolResult,
      decision: input.decision ?? null,
      durationMs: input.durationMs ?? 0,
      tokens,
      cost,
      tenantId: state.run.tenantId ?? null,
    } as any)
    state.steps.push(step)
    state.stepCount = index + 1
    state.tokens += tokens
    state.cost += cost
    const updated = await this.deps.adapter.runs.update(state.run.id, {
      stepCount: state.stepCount,
      tokens: state.tokens,
      cost: state.cost,
    })
    if (updated) state.run = updated
    await this.deps.events.publish(AGENT_EVENTS.AgentStepRecorded, {
      runId: state.run.id,
      stepId: step.id,
      index: step.index,
      type: step.type,
    }, {tenantId: state.run.tenantId, actorId: state.run.actorId, correlationId: state.run.correlationId})
    return step
  }

  private async loop(
    agent: AgentDefinition,
    state: RunState,
    context: AgentContext,
    scopes: string[],
    limits: RunLimits,
    messages: AgentModelMessage[],
    model: AgentModel,
  ): Promise<AgentRunResult> {
    const available = await this.deps.tools.availableFor(agent)
    const toolSchemas = available.map(tool => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }))

    while (true) {
      const remaining = this.remaining(state, limits)
      if (remaining <= 0) return this.fail(state, AGENT_ERRORS.RUN_TIMEOUT, {timeoutMs: limits.timeoutMs})
      if (state.stepCount >= limits.maxSteps) return this.fail(state, AGENT_ERRORS.LOOP_LIMIT_EXCEEDED, {maxSteps: limits.maxSteps})
      if (limits.maxTokens !== undefined && state.tokens >= limits.maxTokens) {
        return this.fail(state, AGENT_ERRORS.BUDGET_EXCEEDED, {dimension: "tokens", limit: limits.maxTokens}, "budget_exhausted")
      }
      if (limits.maxCost !== undefined && state.cost >= limits.maxCost) {
        return this.fail(state, AGENT_ERRORS.BUDGET_EXCEEDED, {dimension: "cost", limit: limits.maxCost}, "budget_exhausted")
      }

      let response: AgentModelResponse
      try {
        response = await withTimeout(model.complete({
          runId: state.run.id,
          agent,
          goal: state.run.goal,
          messages,
          tools: toolSchemas,
          step: state.stepCount,
          maxSteps: limits.maxSteps,
        }), remaining)
      } catch (error: unknown) {
        if (error instanceof TimeoutError) return this.fail(state, AGENT_ERRORS.RUN_TIMEOUT, {timeoutMs: limits.timeoutMs})
        if (isAgentError(error)) return this.fail(state, error, error.details)
        const message = (error as any)?.message ?? String(error)
        return this.fail(state, AGENT_ERRORS.MODEL_INVALID_RESPONSE, {message})
      }

      const tokens = response.tokens ?? 0
      const cost = response.cost ?? 0
      const attachTokens = response.thought ? 0 : tokens
      const attachCost = response.thought ? 0 : cost

      if (response.thought) {
        await this.addStep(state, {type: "thought", content: response.thought}, tokens, cost)
        messages.push({role: "assistant", content: response.thought})
      }

      if (response.toolCall) {
        if (state.toolCallCount >= limits.maxToolCalls) {
          return this.fail(state, AGENT_ERRORS.LOOP_LIMIT_EXCEEDED, {maxToolCalls: limits.maxToolCalls})
        }
        return this.handleToolCall(agent, state, context, scopes, limits, messages, model, {
          name: response.toolCall.name,
          arguments: response.toolCall.arguments ?? {},
        }, attachTokens, attachCost)
      }

      if (response.final !== undefined) {
        const content = String(response.final)
        await this.addStep(state, {type: "final", content}, attachTokens, attachCost)
        return this.complete(agent, state, context, content)
      }

      return this.fail(state, AGENT_ERRORS.MODEL_INVALID_RESPONSE, {reason: "Ni outil ni réponse finale"})
    }
  }

  private async handleToolCall(
    agent: AgentDefinition,
    state: RunState,
    context: AgentContext,
    scopes: string[],
    limits: RunLimits,
    messages: AgentModelMessage[],
    model: AgentModel,
    call: {name: string; arguments: JsonObject},
    tokens: number,
    cost: number,
  ): Promise<AgentRunResult> {
    let tool: ToolDefinition
    try {
      tool = await this.deps.tools.get(call.name)
    } catch (error) {
      return this.fail(state, error as AgentError, {tool: call.name})
    }
    const authorization = this.deps.tools.authorize(agent, tool, {scopes})
    const baseInvocation = {
      runId: state.run.id,
      stepId: null,
      toolName: tool.name,
      args: call.arguments,
      scopes: tool.scopes,
      tenantId: state.run.tenantId ?? null,
    }

    if (authorization.decision === "denied") {
      await this.deps.adapter.invocations.create({
        ...baseInvocation,
        status: "denied",
        decision: "denied",
        durationMs: 0,
        error: authorization.reason,
      } as any)
      await this.addStep(state, {
        type: "decision",
        content: `Outil ${tool.name} refusé : ${authorization.reason}`,
        toolName: tool.name,
        toolArgs: call.arguments,
        decision: "denied",
      }, tokens, cost)
      const definition = authorization.missingScopes.length
        ? AGENT_ERRORS.TOOL_SCOPE_MISSING
        : AGENT_ERRORS.TOOL_DENIED
      return this.fail(state, definition, {
        tool: tool.name,
        reason: authorization.reason,
        missingScopes: authorization.missingScopes,
      })
    }

    if (authorization.decision === "approval_required") {
      const invocation = await this.deps.adapter.invocations.create({
        ...baseInvocation,
        status: "requested",
        decision: "approval_required",
        durationMs: 0,
      } as any)
      const approval = await this.deps.approvals.request({
        runId: state.run.id,
        agentId: agent.id,
        stepId: invocation.id,
        toolName: tool.name,
        args: call.arguments,
        requestedBy: context.actorId ?? context.principalId ?? null,
        tenantId: context.tenantId,
        ttlSeconds: agent.approval.ttlSeconds,
      })
      await this.addStep(state, {
        type: "approval",
        content: `Approbation requise pour l'outil ${tool.name} (demande ${approval.id})`,
        toolName: tool.name,
        toolArgs: call.arguments,
        decision: "approval_required",
      }, tokens, cost)
      state.run = (await this.deps.adapter.runs.update(state.run.id, {status: "awaiting_approval"})) ?? state.run
      await this.deps.events.publish(AGENT_EVENTS.AgentApprovalRequested, {
        runId: state.run.id,
        approvalId: approval.id,
        toolName: tool.name,
        expiresAt: approval.expiresAt,
      }, {tenantId: state.run.tenantId, actorId: state.run.actorId, correlationId: state.run.correlationId})
      const trace = await this.deps.traces.record(state.run, state.steps)
      return {run: state.run, steps: state.steps, trace, approval, result: null}
    }

    const invocation = await this.deps.adapter.invocations.create({
      ...baseInvocation,
      status: "approved",
      decision: "allowed",
      durationMs: 0,
    } as any)
    const toolContext: ToolContext = {
      runId: state.run.id,
      agentId: agent.id,
      agentName: agent.name,
      principalId: context.principalId,
      tenantId: context.tenantId,
      actorId: context.actorId,
      correlationId: context.correlationId,
      scopes,
    }
    try {
      const execution = await this.deps.tools.execute(tool, call.arguments, toolContext)
      const result = toJsonValue(execution.result)
      await this.deps.adapter.invocations.update(invocation.id, {
        status: "completed",
        result,
        durationMs: execution.durationMs,
      })
      await this.addStep(state, {
        type: "tool",
        content: `Appel de l'outil ${tool.name}`,
        toolName: tool.name,
        toolArgs: call.arguments,
        decision: "allowed",
        durationMs: execution.durationMs,
      }, tokens, cost)
      await this.addStep(state, {
        type: "observation",
        content: stringify(result),
        toolName: tool.name,
        toolResult: result,
      })
      messages.push({role: "assistant", content: `Appel de l'outil ${tool.name}(${JSON.stringify(call.arguments)})`})
      messages.push({role: "tool", toolName: tool.name, content: stringify(result)})
      state.toolCallCount += 1
      state.run = (await this.deps.adapter.runs.update(state.run.id, {toolCallCount: state.toolCallCount})) ?? state.run
      await this.deps.events.publish(AGENT_EVENTS.AgentToolInvoked, {
        runId: state.run.id,
        toolName: tool.name,
        status: "completed",
        decision: "allowed",
        durationMs: execution.durationMs,
      }, {tenantId: state.run.tenantId, actorId: state.run.actorId, correlationId: state.run.correlationId})
      return this.loop(agent, state, context, scopes, limits, messages, model)
    } catch (error: unknown) {
      const message = (error as any)?.message ?? String(error)
      await this.deps.adapter.invocations.update(invocation.id, {
        status: error instanceof TimeoutError ? "timeout" : "failed",
        error: message,
      })
      await this.addStep(state, {
        type: "observation",
        content: `Échec de l'outil ${tool.name} : ${message}`,
        toolName: tool.name,
        toolResult: {error: message},
      })
      const definition = isAgentError(error) ? error : AGENT_ERRORS.TOOL_EXECUTION_FAILED
      return this.fail(state, definition, {tool: tool.name, message})
    }
  }

  private async complete(agent: AgentDefinition, state: RunState, context: AgentContext, result: string): Promise<AgentRunResult> {
    state.run = (await this.deps.adapter.runs.update(state.run.id, {
      status: "completed",
      result,
      endedAt: this.iso(),
    })) ?? state.run
    await this.rememberTurn(agent, state, context, result)
    const trace = await this.deps.traces.record(state.run, state.steps)
    await this.deps.events.publish(AGENT_EVENTS.AgentRunCompleted, {
      runId: state.run.id,
      agentId: state.run.agentId,
      status: state.run.status,
      tokens: state.run.tokens,
      cost: state.run.cost,
      durationMs: this.now() - Date.parse(state.run.startedAt),
    }, {tenantId: state.run.tenantId, actorId: state.run.actorId, correlationId: state.run.correlationId})
    return {run: state.run, steps: state.steps, trace, approval: null, result}
  }

  private async rememberTurn(agent: AgentDefinition, state: RunState, context: AgentContext, result: string): Promise<void> {
    if (!agent.memory.conversation) return
    try {
      await this.deps.memory.remember({
        agentId: agent.id,
        scope: "conversation",
        key: `turn-${state.run.id}`,
        content: {goal: state.run.goal, result},
        principalId: context.principalId,
        tenantId: context.tenantId,
      })
    } catch {
      // Memory is a convenience: a failure never corrupts a completed run.
    }
  }

  private async fail(
    state: RunState,
    definition: AgentError | {code: string; message: string},
    details?: Record<string, unknown>,
    status: AgentRunStatus = "failed",
  ): Promise<AgentRunResult> {
    const error = definition instanceof AgentError
      ? definition
      : new AgentError(errorFor(definition.code), details)
    await this.addStep(state, {
      type: "error",
      content: `${error.code}: ${error.message}`,
    })
    state.run = (await this.deps.adapter.runs.update(state.run.id, {
      status,
      error: error.message,
      errorCode: error.code,
      endedAt: this.iso(),
    })) ?? state.run
    const trace = await this.deps.traces.record(state.run, state.steps)
    await this.deps.events.publish(AGENT_EVENTS.AgentRunFailed, {
      runId: state.run.id,
      code: error.code,
      status: state.run.status,
    }, {tenantId: state.run.tenantId, actorId: state.run.actorId, correlationId: state.run.correlationId})
    return {run: state.run, steps: state.steps, trace, approval: null, result: state.run.result ?? null}
  }

  private async getRun(runId: string): Promise<AgentRun> {
    const run = await this.deps.adapter.runs.findById(runId)
    if (!run) throw new AgentError(AGENT_ERRORS.RUN_NOT_FOUND, {runId})
    return run
  }

  private async stepsFor(runId: string): Promise<AgentStep[]> {
    return this.deps.adapter.steps.findMany({runId}, {orderBy: "index", order: "asc"})
  }

  private stateFrom(run: AgentRun, steps: AgentStep[]): RunState {
    return {
      run,
      steps,
      tokens: run.tokens,
      cost: run.cost,
      stepCount: run.stepCount,
      toolCallCount: run.toolCallCount,
    }
  }

  private messagesFor(agent: AgentDefinition, state: RunState, memory = ""): AgentModelMessage[] {
    const messages: AgentModelMessage[] = [
      {role: "system", content: this.systemPrompt(agent, memory)},
      {role: "user", content: this.userPrompt(state.run.goal, state.run.input as JsonObject)},
    ]
    for (const step of state.steps) {
      if (step.type === "thought") messages.push({role: "assistant", content: step.content})
      if (step.type === "tool") {
        messages.push({role: "assistant", content: `Appel de l'outil ${step.toolName}(${JSON.stringify(step.toolArgs ?? {})})`})
      }
      if (step.type === "observation") {
        messages.push({role: "tool", toolName: step.toolName ?? undefined, content: step.content})
      }
      if (step.type === "final") messages.push({role: "assistant", content: step.content})
    }
    return messages
  }

  async approve(approvalId: string, input: ApprovalDecision): Promise<AgentRunResult> {
    const approval = await this.deps.approvals.decide(approvalId, input)
    const run = await this.getRun(approval.runId)
    if (run.status !== "awaiting_approval") {
      throw new AgentError(AGENT_ERRORS.RUN_INVALID_STATE, {runId: run.id, status: run.status})
    }
    await this.deps.events.publish(AGENT_EVENTS.AgentApprovalDecided, {
      runId: run.id,
      approvalId: approval.id,
      decision: approval.status,
      ...(approval.decidedBy ? {decidedBy: approval.decidedBy} : {}),
    }, {tenantId: run.tenantId, actorId: run.actorId, correlationId: run.correlationId})

    const agent = await this.deps.registry.get(run.agentId, run.agentVersion)
    const context: AgentContext = {
      principalId: run.principalId,
      actorId: run.actorId,
      tenantId: run.tenantId,
      correlationId: run.correlationId,
      scopes: [],
    }
    const scopes = await this.effectiveScopes(agent, context)
    const state = this.stateFrom(run, await this.stepsFor(run.id))
    const requested = await this.deps.adapter.invocations.findOne({
      runId: run.id,
      toolName: approval.toolName,
      status: "requested",
    })

    if (approval.status === "denied") {
      if (requested) {
        await this.deps.adapter.invocations.update(requested.id, {
          status: "denied",
          error: approval.reason ?? "Approbation refusée",
        })
      }
      await this.addStep(state, {
        type: "decision",
        content: `Approbation refusée pour ${approval.toolName}${approval.reason ? ` : ${approval.reason}` : ""}`,
        toolName: approval.toolName,
        decision: "denied",
      })
      return this.fail(state, AGENT_ERRORS.APPROVAL_DENIED, {tool: approval.toolName})
    }

    const tool = await this.deps.tools.get(approval.toolName)
    const toolContext: ToolContext = {
      runId: run.id,
      agentId: agent.id,
      agentName: agent.name,
      principalId: context.principalId,
      tenantId: context.tenantId,
      actorId: context.actorId,
      correlationId: context.correlationId,
      scopes,
    }
    try {
      const execution = await this.deps.tools.execute(tool, approval.args, toolContext)
      const result = toJsonValue(execution.result)
      if (requested) {
        await this.deps.adapter.invocations.update(requested.id, {
          status: "completed",
          result,
          durationMs: execution.durationMs,
        })
      }
      await this.addStep(state, {
        type: "decision",
        content: `Approbation accordée pour ${approval.toolName}`,
        toolName: approval.toolName,
        decision: "allowed",
      })
      await this.addStep(state, {
        type: "tool",
        content: `Appel de l'outil ${approval.toolName}`,
        toolName: approval.toolName,
        toolArgs: approval.args,
        decision: "allowed",
        durationMs: execution.durationMs,
      })
      await this.addStep(state, {
        type: "observation",
        content: stringify(result),
        toolName: approval.toolName,
        toolResult: result,
      })
      state.toolCallCount += 1
      state.run = (await this.deps.adapter.runs.update(run.id, {
        status: "running",
        toolCallCount: state.toolCallCount,
      })) ?? state.run
      const memory = await this.memoryContext(agent, context)
      return this.loop(agent, state, context, scopes, this.limits(agent), this.messagesFor(agent, state, memory), this.model)
    } catch (error: unknown) {
      const message = (error as any)?.message ?? String(error)
      if (requested) {
        await this.deps.adapter.invocations.update(requested.id, {status: "failed", error: message})
      }
      const definition = isAgentError(error) ? error : AGENT_ERRORS.TOOL_EXECUTION_FAILED
      return this.fail(state, definition, {tool: approval.toolName, message})
    }
  }

  async cancel(runId: string, reason = "Annulation demandée"): Promise<AgentRunResult> {
    const run = await this.getRun(runId)
    if (TERMINAL.includes(run.status)) {
      throw new AgentError(AGENT_ERRORS.RUN_INVALID_STATE, {runId, status: run.status})
    }
    const state = this.stateFrom(run, await this.stepsFor(runId))
    for (const approval of await this.deps.approvals.pendingForRun(runId)) {
      await this.deps.adapter.approvals.update(approval.id, {status: "expired", reason})
    }
    await this.addStep(state, {type: "decision", content: `Exécution annulée : ${reason}`})
    state.run = (await this.deps.adapter.runs.update(runId, {
      status: "cancelled",
      error: reason,
      errorCode: AGENT_ERRORS.RUN_CANCELLED.code,
      endedAt: this.iso(),
    })) ?? state.run
    const trace = await this.deps.traces.record(state.run, state.steps)
    await this.deps.events.publish(AGENT_EVENTS.AgentRunFailed, {
      runId,
      code: AGENT_ERRORS.RUN_CANCELLED.code,
      status: state.run.status,
    }, {tenantId: run.tenantId, actorId: run.actorId, correlationId: run.correlationId})
    return {run: state.run, steps: state.steps, trace, approval: null, result: null}
  }

  async inspect(runId: string): Promise<{run: AgentRun; steps: AgentStep[]; trace: AgentTrace | null}> {
    const run = await this.getRun(runId)
    const steps = await this.stepsFor(runId)
    let trace: AgentTrace | null = null
    try {
      trace = await this.deps.traces.get(runId)
    } catch {
      trace = null
    }
    return {run, steps, trace}
  }

  async listRuns(filter: {agentId?: string; status?: AgentRunStatus; tenantId?: string | null; limit?: number} = {}): Promise<AgentRun[]> {
    const where: Partial<AgentRun> = {}
    if (filter.agentId) where.agentId = filter.agentId
    if (filter.status) where.status = filter.status
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    return this.deps.adapter.runs.findMany(where, {orderBy: "createdAt", order: "desc", limit: filter.limit ?? 50})
  }

  async replay(runId: string, options: {model?: AgentModel} = {}): Promise<{
    original: AgentRun
    replayed: AgentRunResult
    differences: string[]
    replay: AgentReplay
  }> {
    const original = await this.getRun(runId)
    const agent = await this.deps.registry.get(original.agentId, original.agentVersion)
    let originalTrace: AgentTrace | null = null
    try {
      originalTrace = await this.deps.traces.get(runId)
    } catch {
      originalTrace = null
    }
    const replayed = await this.run(agent, {
      goal: original.goal,
      input: original.input as JsonObject,
      principalId: original.principalId,
      actorId: original.actorId,
      tenantId: original.tenantId,
      correlationId: original.correlationId,
      model: options.model,
    })
    const differences = originalTrace && replayed.trace
      ? this.deps.traces.compare(originalTrace, replayed.trace)
      : ["trace:missing"]
    const replay = await this.deps.adapter.replays.create({
      runId: original.id,
      agentId: original.agentId,
      agentVersion: original.agentVersion,
      replayedAt: this.iso(),
      differences,
      trace: replayed.trace ?? {
        id: "",
        createdAt: this.iso(),
        updatedAt: this.iso(),
        runId: original.id,
        agentId: original.agentId,
        agentVersion: original.agentVersion,
        status: replayed.run.status,
        steps: replayed.steps,
        redacted: true,
        tokens: replayed.run.tokens,
        cost: replayed.run.cost,
        tenantId: replayed.run.tenantId ?? null,
      },
    } as any)
    return {original, replayed, differences, replay}
  }

  private async result(run: AgentRun): Promise<AgentRunResult> {
    const steps = await this.stepsFor(run.id)
    let trace: AgentTrace | null = null
    try {
      trace = await this.deps.traces.get(run.id)
    } catch {
      trace = null
    }
    return {run, steps, trace, approval: null, result: run.result ?? null}
  }
}
