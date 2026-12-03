import type {
  AgentDefinition,
  AgentDefinitionInput,
  AgentStatus,
  AgentVersion,
  AgentsAdapter,
  AgentsConfig,
  CapabilityId,
} from "./types.ts"
import {hashValue} from "./utils/redact.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {harvestAgentModule, type HarvestedAgent} from "./decorators.ts"

const NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item === undefined) continue
      output[key] = compact(item)
    }
    return output as T
  }
  return value
}

export class AgentRegistry {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  supports(capability: CapabilityId): boolean {
    return this.config.capabilities.includes(capability) && this.adapter.capabilities.includes(capability)
  }

  validate(input: AgentDefinitionInput): AgentDefinitionInput {
    const name = String(input.name ?? "").trim()
    if (!NAME_PATTERN.test(name)) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {
        field: "name",
        value: name,
        hint: "Utiliser des minuscules, des chiffres et des tirets.",
      })
    }
    if (!input.instructions || !input.instructions.trim()) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "instructions", agent: name})
    }
    if (input.tools && (!Array.isArray(input.tools) || input.tools.some(tool => typeof tool !== "string"))) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "tools", agent: name})
    }
    if (input.scopes && (!Array.isArray(input.scopes) || input.scopes.some(scope => typeof scope !== "string"))) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "scopes", agent: name})
    }
    const maxSteps = input.planning?.maxSteps ?? input.budget?.maxSteps ?? this.config.planning.maxSteps
    const maxToolCalls = input.planning?.maxToolCalls ?? input.budget?.maxToolCalls ?? this.config.planning.maxToolCalls
    if (maxSteps < 1 || maxSteps > 100) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "planning.maxSteps", value: maxSteps})
    }
    if (maxToolCalls < 0 || maxToolCalls > 1_000) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "planning.maxToolCalls", value: maxToolCalls})
    }
    return {...input, name}
  }

  resolveInput(input: AgentDefinitionInput): Omit<AgentDefinitionInput, "name"> & Required<Pick<AgentDefinitionInput, "name">> {
    const validated = this.validate(input)
    return compact({
      ...validated,
      description: validated.description ?? "",
      instructions: validated.instructions ?? "",
      model: validated.model ?? this.config.defaultModel,
      status: validated.status ?? "draft",
      tools: validated.tools ?? [],
      memory: {
        conversation: validated.memory?.conversation ?? this.config.memory.enabled,
        longTerm: validated.memory?.longTerm ?? this.config.memory.longTerm,
      },
      planning: {
        strategy: validated.planning?.strategy ?? this.config.planning.strategy,
        maxSteps: validated.planning?.maxSteps ?? this.config.planning.maxSteps,
        maxToolCalls: validated.planning?.maxToolCalls ?? this.config.planning.maxToolCalls,
        timeoutMs: validated.planning?.timeoutMs ?? this.config.planning.timeoutMs,
      },
      budget: {
        ...this.config.budget,
        ...(validated.budget ?? {}),
        maxTokens: validated.budget?.maxTokens ?? this.config.budget.maxTokens,
        maxCost: validated.budget?.maxCost ?? this.config.budget.maxCost,
        currency: validated.budget?.currency ?? this.config.budget.currency,
      },
      approval: {
        requiredFor: validated.approval?.requiredFor ?? this.config.approval.requiredFor,
        ttlSeconds: validated.approval?.ttlSeconds ?? this.config.approval.ttlSeconds,
        onExpiry: validated.approval?.onExpiry ?? this.config.approval.onExpiry,
      },
      scopes: validated.scopes ?? [],
      ownerId: validated.ownerId ?? null,
      tenantId: validated.tenantId ?? null,
      source: validated.source ?? null,
      metadata: validated.metadata ?? {},
    })
  }

  async define(input: AgentDefinitionInput): Promise<AgentDefinition> {
    if (!this.supports("definitions")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "definitions"})
    }
    const resolved = this.resolveInput(input)
    const existing = await this.adapter.agents.findOne({name: resolved.name})
    if (!existing) {
      const definition = await this.adapter.agents.create({
        ...resolved,
        version: 1,
        tenantId: resolved.tenantId ?? null,
      } as any)
      await this.recordVersion(definition)
      return definition
    }
    const next = await this.adapter.agents.update(existing.id, {
      ...resolved,
      version: existing.version + 1,
    } as Partial<AgentDefinition>)
    if (!next) throw new AgentError(AGENT_ERRORS.AGENT_NOT_FOUND, {agent: resolved.name})
    await this.recordVersion(next)
    return next
  }

  private async recordVersion(definition: AgentDefinition): Promise<AgentVersion> {
    return this.adapter.versions.create({
      agentId: definition.id,
      name: definition.name,
      version: definition.version,
      status: definition.status,
      snapshot: structuredClone(definition),
      hash: hashValue(definition),
      publishedAt: definition.status === "active" ? new Date().toISOString() : null,
      publishedBy: null,
    })
  }

  async publish(nameOrId: string, publishedBy?: string | null): Promise<AgentDefinition> {
    const definition = await this.get(nameOrId)
    const updated = await this.adapter.agents.update(definition.id, {status: "active"})
    if (!updated) throw new AgentError(AGENT_ERRORS.AGENT_NOT_FOUND, {agent: nameOrId})
    const version = await this.adapter.versions.findOne({agentId: definition.id, version: definition.version})
    if (version) {
      await this.adapter.versions.update(version.id, {
        status: "active",
        publishedAt: new Date().toISOString(),
        publishedBy: publishedBy ?? null,
      })
    } else {
      await this.recordVersion(updated)
    }
    return updated
  }

  async retire(nameOrId: string): Promise<AgentDefinition> {
    const definition = await this.get(nameOrId)
    const updated = await this.adapter.agents.update(definition.id, {status: "retired"})
    if (!updated) throw new AgentError(AGENT_ERRORS.AGENT_NOT_FOUND, {agent: nameOrId})
    return updated
  }

  async get(nameOrId: string, version?: number): Promise<AgentDefinition> {
    let definition: AgentDefinition | null = null
    if (version !== undefined) {
      const record = await this.adapter.versions.findOne({
        ...(await this.agentIdFor(nameOrId)),
        version,
      })
      if (!record) throw new AgentError(AGENT_ERRORS.AGENT_VERSION_NOT_FOUND, {agent: nameOrId, version})
      return record.snapshot
    }
    definition = await this.adapter.agents.findById(nameOrId)
    if (!definition) definition = await this.adapter.agents.findOne({name: nameOrId})
    if (!definition) throw new AgentError(AGENT_ERRORS.AGENT_NOT_FOUND, {agent: nameOrId})
    return definition
  }

  private async agentIdFor(nameOrId: string): Promise<{agentId: string}> {
    const byId = await this.adapter.agents.findById(nameOrId)
    if (byId) return {agentId: byId.id}
    const byName = await this.adapter.agents.findOne({name: nameOrId})
    if (byName) return {agentId: byName.id}
    throw new AgentError(AGENT_ERRORS.AGENT_NOT_FOUND, {agent: nameOrId})
  }

  async list(filter: {status?: AgentStatus; tenantId?: string | null} = {}): Promise<AgentDefinition[]> {
    const where: Record<string, unknown> = {}
    if (filter.status) where.status = filter.status
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    return this.adapter.agents.findMany(where as Partial<AgentDefinition>, {orderBy: "createdAt", order: "asc"})
  }

  async history(nameOrId: string): Promise<AgentVersion[]> {
    const {agentId} = await this.agentIdFor(nameOrId)
    return this.adapter.versions.findMany({agentId}, {orderBy: "version", order: "asc"})
  }

  async requireRunnable(nameOrId: string): Promise<AgentDefinition> {
    const definition = await this.get(nameOrId)
    if (definition.status === "retired") {
      throw new AgentError(AGENT_ERRORS.AGENT_RETIRED, {agent: definition.name})
    }
    return definition
  }

  harvest(module: Record<string, any>, source?: string): HarvestedAgent[] {
    return harvestAgentModule(module, source)
  }

  async defineArtifact(module: Record<string, any>, source?: string): Promise<{agents: AgentDefinition[]; harvested: HarvestedAgent[]}> {
    const harvested = this.harvest(module, source)
    const agents: AgentDefinition[] = []
    for (const item of harvested) {
      agents.push(await this.define(item.definition))
    }
    return {agents, harvested}
  }
}
