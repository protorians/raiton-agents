import type {
  AgentDefinition,
  AgentsAdapter,
  AgentsConfig,
  JsonObject,
  ToolContext,
  ToolDecision,
  ToolDefinition,
  ToolRegistration,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {validateSchema} from "./utils/schema.ts"
import {withTimeout, TimeoutError} from "./utils/async.ts"
import {hashValue} from "./utils/redact.ts"

const TOOL_NAME = /^[a-zA-Z][a-zA-Z0-9_.-]*$/

export interface ToolAuthorization {
  decision: ToolDecision
  reason: string
  missingScopes: string[]
}

export interface ToolExecution {
  result: unknown
  durationMs: number
}

export class ToolRegistry {
  private readonly handlers = new Map<string, NonNullable<ToolRegistration["handler"]>>()

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  async register(input: ToolRegistration): Promise<ToolDefinition> {
    const name = String(input.name ?? "").trim()
    if (!TOOL_NAME.test(name)) {
      throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {field: "name", value: name})
    }
    const inputSchema = (input.inputSchema ?? {type: "object", properties: {}}) as JsonObject
    if (inputSchema.type !== "object") {
      throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {tool: name, field: "inputSchema.type"})
    }
    const existing = await this.adapter.tools.findOne({name})
    const data = {
      name,
      description: input.description ?? name,
      inputSchema,
      outputSchema: input.outputSchema,
      scopes: input.scopes ?? [],
      sensitive: input.sensitive ?? false,
      source: input.source ?? "code",
      enabled: input.enabled ?? true,
      timeoutMs: input.timeoutMs,
      version: input.version ?? "1",
      hash: hashValue({inputSchema, outputSchema: input.outputSchema ?? null}),
      egress: input.egress ?? [],
      estimatedTokens: input.estimatedTokens,
      estimatedCost: input.estimatedCost,
      metadata: input.metadata ?? {},
    }
    if (input.handler) this.handlers.set(name, input.handler)
    if (existing) {
      const updated = await this.adapter.tools.update(existing.id, data as Partial<ToolDefinition>)
      return updated ?? existing
    }
    return this.adapter.tools.create(data as any)
  }

  async registerMany(inputs: ToolRegistration[]): Promise<ToolDefinition[]> {
    const output: ToolDefinition[] = []
    for (const input of inputs) output.push(await this.register(input))
    return output
  }

  async unregister(name: string): Promise<boolean> {
    const existing = await this.adapter.tools.findOne({name})
    this.handlers.delete(name)
    if (!existing) return false
    return this.adapter.tools.delete(existing.id)
  }

  async get(name: string): Promise<ToolDefinition> {
    const tool = await this.adapter.tools.findOne({name})
    if (!tool) throw new AgentError(AGENT_ERRORS.TOOL_NOT_FOUND, {tool: name})
    return tool
  }

  async list(filter: {enabled?: boolean; source?: string} = {}): Promise<ToolDefinition[]> {
    const where: Partial<ToolDefinition> = {}
    if (filter.enabled !== undefined) where.enabled = filter.enabled
    if (filter.source !== undefined) where.source = filter.source as any
    return this.adapter.tools.findMany(where, {orderBy: "name", order: "asc"})
  }

  async availableFor(agent: AgentDefinition): Promise<ToolDefinition[]> {
    const tools = await this.list({enabled: true})
    return tools.filter(tool => agent.tools.includes("*") || agent.tools.includes(tool.name))
  }

  authorize(agent: AgentDefinition, tool: ToolDefinition, context: Pick<ToolContext, "scopes"> = {scopes: []}): ToolAuthorization {
    if (!tool.enabled) {
      return {decision: "denied", reason: "Outil désactivé", missingScopes: []}
    }
    if (this.config.sandbox.deniedTools.includes(tool.name)) {
      return {decision: "denied", reason: "Outil présent dans la liste de refus du bac à sable", missingScopes: []}
    }
    if (!agent.tools.includes("*") && !agent.tools.includes(tool.name)) {
      return {decision: "denied", reason: "Outil absent de la définition de l'agent", missingScopes: []}
    }
    const granted = new Set([...(agent.scopes ?? []), ...(context.scopes ?? [])])
    const missing = tool.scopes.filter(scope => !granted.has(scope))
    if (this.config.tools.requireScopes && missing.length > 0) {
      return {decision: "denied", reason: "Scopes requis absents", missingScopes: missing}
    }
    if (this.config.sandbox.allowedScopes.length > 0) {
      const outsideSandbox = tool.scopes.filter(scope => !this.config.sandbox.allowedScopes.includes(scope))
      if (outsideSandbox.length > 0) {
        return {decision: "denied", reason: "Scope hors du bac à sable", missingScopes: outsideSandbox}
      }
    }
    if (this.approvalRequired(agent, tool)) {
      return {decision: "approval_required", reason: "Approbation humaine requise", missingScopes: []}
    }
    return {decision: "allowed", reason: "Autorisé", missingScopes: []}
  }

  approvalRequired(agent: AgentDefinition, tool: ToolDefinition): boolean {
    if (!tool.sensitive) {
      const required = agent.approval.requiredFor ?? []
      return required.includes("*") || required.includes(tool.name)
    }
    return true
  }

  async execute(tool: ToolDefinition, args: JsonObject, context: ToolContext, maxTimeoutMs?: number): Promise<ToolExecution> {
    const validation = validateSchema(tool.inputSchema as Record<string, any>, args)
    if (!validation.valid) {
      throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {
        tool: tool.name,
        errors: validation.errors,
      })
    }
    const handler = this.handlers.get(tool.name)
    if (!handler) {
      throw new AgentError(AGENT_ERRORS.TOOL_EXECUTION_FAILED, {
        tool: tool.name,
        hint: "Aucun handler n'est enregistré pour cet outil (MCP/OpenAPI non encore résolu).",
      })
    }
    const started = Date.now()
    const configured = tool.timeoutMs ?? contextTimeout(context) ?? this.config.planning.timeoutMs
    const timeoutMs = maxTimeoutMs === undefined
      ? configured
      : Math.max(1, Math.min(configured, maxTimeoutMs))
    try {
      const result = await withTimeout(
        Promise.resolve(handler(args, context)),
        timeoutMs,
      )
      if (tool.outputSchema) {
        const output = validateSchema(tool.outputSchema as Record<string, any>, result)
        if (!output.valid) {
          throw new AgentError(AGENT_ERRORS.TOOL_OUTPUT_INVALID, {
            tool: tool.name,
            errors: output.errors,
          })
        }
      }
      return {result, durationMs: Date.now() - started}
    } catch (error: any) {
      if (error instanceof TimeoutError) {
        throw new AgentError(AGENT_ERRORS.TOOL_TIMEOUT, {tool: tool.name, timeoutMs: error.timeoutMs})
      }
      if (error instanceof AgentError) throw error
      throw new AgentError(AGENT_ERRORS.TOOL_EXECUTION_FAILED, {
        tool: tool.name,
        message: error?.message ?? String(error),
      })
    }
  }
}

function contextTimeout(_context: ToolContext): number | undefined {
  return undefined
}
