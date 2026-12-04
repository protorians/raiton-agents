import type {
  AgentContext,
  AgentDefinition,
  AgentEvalRun,
  AgentReplay,
  AgentRun,
  AgentRunOptions,
  AgentRunResult,
  AgentScenario,
  AgentStep,
  AgentTrace,
  AgentsConfig,
  ApprovalDecision,
  JsonObject,
  ReplayMode,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {validateSchema} from "./utils/schema.ts"
import type {AgentEventPublisher} from "./events.ts"
import {AGENT_EVENTS} from "./events.ts"

export interface McpServerTool {
  name: string
  description: string
  inputSchema: JsonObject
  outputSchema?: JsonObject
  scope: string
  sensitive: boolean
  audit: boolean
}

export interface McpCallContext extends AgentContext {
  principalId?: string | null
  tenantId?: string | null
  scopes?: string[]
}

export interface McpAgentsApi {
  run(agent: string, options: AgentRunOptions): Promise<AgentRunResult>
  inspect(runId: string, context?: {tenantId?: string | null}): Promise<{run: AgentRun; steps: AgentStep[]; trace: AgentTrace | null}>
  listAgents(filter?: {status?: string; tenantId?: string | null}): Promise<AgentDefinition[]>
  approve(approvalId: string, decision: ApprovalDecision): Promise<AgentRunResult>
  cancel(runId: string, reason?: string, context?: {tenantId?: string | null}): Promise<AgentRunResult>
  replay(runId: string, options?: {mode?: ReplayMode; context?: {tenantId?: string | null}}): Promise<{
    original: AgentRun
    replayed: AgentRunResult
    differences: string[]
    replay: AgentReplay
  }>
  evaluate?(agent: string, scenarios: AgentScenario[], options?: {tenantId?: string | null; gate?: boolean}): Promise<AgentEvalRun>
}

const TOOLS: McpServerTool[] = [
  {
    name: "agent.run",
    description: "Lancer un agent avec un objectif et des paramètres validés.",
    scope: "agents:run",
    sensitive: false,
    audit: true,
    outputSchema: {type: "object"},
    inputSchema: {
      type: "object",
      properties: {
        agent: {type: "string"},
        goal: {type: "string"},
        input: {type: "object"},
        budget: {type: "object"},
        idempotencyKey: {type: "string"},
        delegationToken: {type: "string"},
      },
      required: ["agent", "goal"],
      additionalProperties: false,
    },
  },
  {
    name: "agent.inspect",
    description: "Lire l'état, la trace et les étapes d'une exécution.",
    scope: "agents:read",
    sensitive: false,
    audit: true,
    outputSchema: {type: "object"},
    inputSchema: {
      type: "object",
      properties: {runId: {type: "string"}},
      required: ["runId"],
      additionalProperties: false,
    },
  },
  {
    name: "agent.list",
    description: "Lister les agents, versions et capacités disponibles.",
    scope: "agents:read",
    sensitive: false,
    audit: true,
    outputSchema: {type: "array"},
    inputSchema: {
      type: "object",
      properties: {status: {type: "string"}},
      additionalProperties: false,
    },
  },
  {
    name: "agent.approve",
    description: "Accorder ou refuser une approbation humaine.",
    scope: "agents:approve",
    sensitive: true,
    audit: true,
    outputSchema: {type: "object"},
    inputSchema: {
      type: "object",
      properties: {
        approvalId: {type: "string"},
        decision: {type: "string", enum: ["approved", "denied"]},
        reason: {type: "string"},
      },
      required: ["approvalId", "decision"],
      additionalProperties: false,
    },
  },
  {
    name: "agent.cancel",
    description: "Arrêter une exécution et libérer ses ressources.",
    scope: "agents:control",
    sensitive: true,
    audit: true,
    outputSchema: {type: "object"},
    inputSchema: {
      type: "object",
      properties: {runId: {type: "string"}, reason: {type: "string"}},
      required: ["runId"],
      additionalProperties: false,
    },
  },
  {
    name: "agent.replay",
    description: "Rejouer une exécution avec les versions enregistrées.",
    scope: "agents:replay",
    sensitive: false,
    audit: true,
    outputSchema: {type: "object"},
    inputSchema: {
      type: "object",
      properties: {
        runId: {type: "string"},
        mode: {type: "string", enum: ["strict", "live"]},
      },
      required: ["runId"],
      additionalProperties: false,
    },
  },
]

/** Expose the agent runtime as MCP tools without duplicating business logic. */
export class McpServerService {
  private readonly rates = new Map<string, {window: number; count: number}>()

  constructor(
    private readonly config: AgentsConfig,
    private readonly api: McpAgentsApi,
    private readonly now: () => number = () => Date.now(),
    private readonly events?: AgentEventPublisher,
  ) {}

  private assertEnabled(): void {
    if (!this.config.capabilities.includes("mcp-server")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "mcp-server"})
    }
    if (!this.config.mcp.server.enabled) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "mcp-server", reason: "disabled"})
    }
  }

  listTools(): McpServerTool[] {
    return TOOLS.map(tool => structuredClone(tool))
  }

  manifest(): {name: string; version: number; scopes: string[]; tools: McpServerTool[]} {
    return {
      name: "raiton-agents",
      version: 1,
      scopes: this.config.mcp.server.scopes,
      tools: this.listTools(),
    }
  }

  private rateLimit(tool: McpServerTool, context: McpCallContext): void {
    const key = `${context.tenantId ?? "-"}:${context.principalId ?? "-"}:${tool.name}`
    const now = this.now()
    const current = this.rates.get(key)
    if (!current || now - current.window >= 60_000) {
      this.rates.set(key, {window: now, count: 1})
      return
    }
    if (current.count >= this.config.mcp.server.rateLimitPerMinute) {
      throw new AgentError(AGENT_ERRORS.RATE_LIMITED, {
        tool: tool.name,
        limit: this.config.mcp.server.rateLimitPerMinute,
      })
    }
    current.count += 1
  }

  private authorize(tool: McpServerTool, context: McpCallContext): void {
    const scopes = context.scopes ?? []
    if (!scopes.includes(tool.scope)) {
      throw new AgentError(AGENT_ERRORS.TOOL_SCOPE_MISSING, {
        tool: tool.name,
        missingScopes: [tool.scope],
      })
    }
    if (this.config.mcp.server.scopes.length > 0 && !this.config.mcp.server.scopes.includes(tool.scope)) {
      throw new AgentError(AGENT_ERRORS.SANDBOX_LIMIT, {
        tool: tool.name,
        scope: tool.scope,
        allowed: this.config.mcp.server.scopes,
      })
    }
  }

  private rejectClientElevation(args: Record<string, unknown>): void {
    for (const field of ["tenantId", "principalId", "actorId", "scopes"]) {
      if (args[field] !== undefined) {
        throw new AgentError(AGENT_ERRORS.SCOPE_ESCALATION_BLOCKED, {field})
      }
    }
  }

  private context(context: McpCallContext): AgentContext {
    return {
      tenantId: context.tenantId ?? null,
      principalId: context.principalId ?? null,
      actorId: context.actorId ?? context.principalId ?? null,
      correlationId: context.correlationId ?? null,
      scopes: context.scopes ?? [],
    }
  }

  private async assertRunVisible(runId: string, context: McpCallContext): Promise<AgentRun> {
    const inspection = await this.api.inspect(runId, {tenantId: context.tenantId ?? null})
    if ((inspection.run.tenantId ?? null) !== (context.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.RUN_NOT_FOUND, {runId})
    }
    return inspection.run
  }

  async callTool(name: string, args: JsonObject, context: McpCallContext = {}): Promise<unknown> {
    this.assertEnabled()
    const tool = TOOLS.find(item => item.name === name)
    if (!tool) throw new AgentError(AGENT_ERRORS.TOOL_NOT_FOUND, {tool: name})
    this.authorize(tool, context)
    this.rateLimit(tool, context)
    const input = (args ?? {}) as Record<string, unknown>
    this.rejectClientElevation(input)
    const validation = validateSchema(tool.inputSchema as Record<string, any>, input)
    if (!validation.valid) {
      throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {tool: name, errors: validation.errors})
    }
    const ctx = this.context(context)

    try {
      const result = await this.dispatch(name, input, ctx, context)
      if (tool.outputSchema) {
        const output = validateSchema(tool.outputSchema as Record<string, any>, result)
        if (!output.valid) {
          throw new AgentError(AGENT_ERRORS.TOOL_OUTPUT_INVALID, {tool: name, errors: output.errors})
        }
      }
      if (tool.audit) {
        await this.events?.publish(AGENT_EVENTS.AgentMcpInvoked, {
          server: "raiton-agents",
          tool: name,
          status: "completed",
        }, {tenantId: context.tenantId, actorId: context.principalId, correlationId: context.correlationId})
      }
      return result
    } catch (error) {
      await this.events?.publish(AGENT_EVENTS.AgentMcpInvoked, {
        server: "raiton-agents",
        tool: name,
        status: "failed",
      }, {tenantId: context.tenantId, actorId: context.principalId, correlationId: context.correlationId})
      throw error
    }
  }

  private async dispatch(
    name: string,
    input: Record<string, unknown>,
    ctx: AgentContext,
    context: McpCallContext,
  ): Promise<unknown> {
    switch (name) {
      case "agent.run":
        return this.api.run(String(input.agent), {
          goal: String(input.goal),
          input: input.input as JsonObject | undefined,
          budget: input.budget as any,
          idempotencyKey: input.idempotencyKey ? String(input.idempotencyKey) : null,
          delegationToken: input.delegationToken ? String(input.delegationToken) : null,
          ...ctx,
        })
      case "agent.inspect":
        await this.assertRunVisible(String(input.runId), context)
        return this.api.inspect(String(input.runId), {tenantId: context.tenantId ?? null})
      case "agent.list":
        return this.api.listAgents({
          status: input.status ? String(input.status) : undefined,
          tenantId: context.tenantId ?? null,
        })
      case "agent.approve":
        return this.api.approve(String(input.approvalId), {
          decision: input.decision as "approved" | "denied",
          reason: input.reason ? String(input.reason) : undefined,
          decidedBy: context.principalId ?? null,
          tenantId: context.tenantId ?? null,
        })
      case "agent.cancel":
        await this.assertRunVisible(String(input.runId), context)
        return this.api.cancel(String(input.runId), input.reason ? String(input.reason) : undefined, {
          tenantId: context.tenantId ?? null,
        })
      case "agent.replay":
        await this.assertRunVisible(String(input.runId), context)
        return this.api.replay(String(input.runId), {
          mode: (input.mode as ReplayMode | undefined) ?? "strict",
          context: {tenantId: context.tenantId ?? null},
        })
      default:
        throw new AgentError(AGENT_ERRORS.TOOL_NOT_FOUND, {tool: name})
    }
  }
}
