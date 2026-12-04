import type {
  AgentsAdapter,
  AgentsConfig,
  JsonValue,
  MemoryInput,
  MemoryQuery,
  MemoryRecord,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

function scopeOf(input: MemoryInput): MemoryRecord["scope"] {
  return input.scope ?? "conversation"
}

export class AgentMemory {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  private assertEnabled(agentLongTerm = false): void {
    if (!this.config.capabilities.includes("memory") || !this.config.memory.enabled) {
      throw new AgentError(AGENT_ERRORS.MEMORY_DISABLED)
    }
    if (agentLongTerm && !this.config.memory.longTerm) {
      throw new AgentError(AGENT_ERRORS.MEMORY_DISABLED, {scope: "long-term"})
    }
  }

  async remember(input: MemoryInput): Promise<MemoryRecord> {
    const scope = scopeOf(input)
    this.assertEnabled(scope === "long-term")
    if (this.config.mode === "multi" && input.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "memory.remember"})
    }
    const tenantId = input.tenantId ?? null
    const principalId = input.principalId ?? null
    const existing = await this.adapter.memories.findOne({
      agentId: input.agentId,
      scope,
      key: input.key,
      tenantId,
      principalId,
    } as Partial<MemoryRecord>)
    const ttlDays = input.ttlDays ?? this.config.memory.ttlDays
    const expiresAt = ttlDays > 0 ? new Date(Date.now() + ttlDays * 86_400_000).toISOString() : null
    const data = {
      agentId: input.agentId,
      scope,
      key: input.key,
      content: input.content,
      principalId,
      tenantId,
      expiresAt,
      metadata: input.metadata ?? {},
    }
    let record: MemoryRecord
    if (existing) {
      record = (await this.adapter.memories.update(existing.id, data as Partial<MemoryRecord>)) ?? existing
    } else {
      record = await this.adapter.memories.create(data as any)
    }
    await this.enforceLimit(input.agentId, scope, tenantId, principalId)
    return record
  }

  private async enforceLimit(agentId: string, scope: MemoryRecord["scope"], tenantId: string | null, principalId: string | null): Promise<void> {
    const total = await this.adapter.memories.count({agentId, scope, tenantId, principalId} as Partial<MemoryRecord>)
    const max = this.config.memory.maxRecords
    if (max <= 0 || total <= max) return
    const oldest = await this.adapter.memories.findMany(
      {agentId, scope, tenantId, principalId} as Partial<MemoryRecord>,
      {orderBy: "createdAt", order: "asc", limit: total - max},
    )
    for (const record of oldest) await this.adapter.memories.delete(record.id)
  }

  async recall(query: MemoryQuery): Promise<MemoryRecord[]> {
    const scope = query.scope
    this.assertEnabled(scope === "long-term")
    if (this.config.mode === "multi" && query.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "memory.recall"})
    }
    const where: Partial<MemoryRecord> = {
      agentId: query.agentId,
      principalId: query.principalId ?? null,
      tenantId: query.tenantId ?? null,
    }
    if (scope) where.scope = scope
    if (query.key) where.key = query.key
    const records = await this.adapter.memories.findMany(where, {
      orderBy: "createdAt",
      order: "desc",
      limit: query.limit ?? 20,
    })
    return records.filter(record => !record.expiresAt || record.expiresAt > new Date().toISOString())
  }

  async forget(id: string, context: {tenantId?: string | null; principalId?: string | null} = {}): Promise<boolean> {
    this.assertEnabled()
    if (this.config.mode === "multi" && context.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "memory.forget"})
    }
    const record = await this.adapter.memories.findById(id)
    if (!record) throw new AgentError(AGENT_ERRORS.MEMORY_RECORD_NOT_FOUND, {id})
    if (context.tenantId !== undefined && (record.tenantId ?? null) !== (context.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.MEMORY_RECORD_NOT_FOUND, {id})
    }
    if (context.principalId !== undefined && (record.principalId ?? null) !== (context.principalId ?? null)) {
      throw new AgentError(AGENT_ERRORS.MEMORY_RECORD_NOT_FOUND, {id})
    }
    return this.adapter.memories.delete(id)
  }

  async clear(agentId: string, scope?: MemoryRecord["scope"], context: {tenantId?: string | null; principalId?: string | null} = {}): Promise<number> {
    this.assertEnabled()
    if (this.config.mode === "multi" && context.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "memory.clear"})
    }
    const where: Partial<MemoryRecord> = {
      agentId,
      tenantId: context.tenantId ?? null,
      principalId: context.principalId ?? null,
    }
    if (scope) where.scope = scope
    const records = await this.adapter.memories.findMany(where)
    for (const record of records) await this.adapter.memories.delete(record.id)
    return records.length
  }

  async context(agentId: string, context: {tenantId?: string | null; principalId?: string | null; limit?: number} = {}): Promise<string> {
    const records = await this.recall({agentId, ...context})
    if (records.length === 0) return ""
    const lines: string[] = []
    let tokens = 0
    for (const record of records.reverse()) {
      const line = `- ${record.key}: ${typeof record.content === "string" ? record.content : JSON.stringify(record.content)}`
      const estimate = Math.ceil(line.length / 4)
      if ((this.config.memory.maxTokens ?? 4_000) > 0 && tokens + estimate > (this.config.memory.maxTokens ?? 4_000)) break
      lines.push(line)
      tokens += estimate
    }
    return lines.join("\n")
  }

  static content(value: JsonValue): string {
    return typeof value === "string" ? value : JSON.stringify(value)
  }
}
