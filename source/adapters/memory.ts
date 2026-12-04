import type {
  AgentDefinition,
  AgentEvalBaseline,
  AgentEvalRun,
  AgentHandoff,
  AgentIdentity,
  AgentReplay,
  AgentRun,
  AgentStep,
  AgentTrace,
  AgentVersion,
  AgentsAdapter,
  AdapterOperationMatrix,
  ApprovalRequest,
  AuditRecord,
  BaseRecord,
  CapabilityId,
  DelegationTokenRecord,
  DsrRequestRecord,
  DurableKillSwitchRecord,
  LegalHoldRecord,
  McpServerRegistration,
  McpToolSnapshot,
  MemoryRecord,
  OutboxRecord,
  Repository,
  RepositoryQuery,
  ToolDefinition,
  ToolInvocation,
} from "../types.ts"
import {IMPLEMENTED_CAPABILITIES} from "../types.ts"

type Data<T extends BaseRecord> = Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id" | "createdAt" | "updatedAt">>

function clone<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value)
  return JSON.parse(JSON.stringify(value))
}

function matches<T extends BaseRecord>(record: T, where?: Partial<T>): boolean {
  if (!where) return true
  for (const [key, expected] of Object.entries(where)) {
    if (expected === undefined) continue
    const actual = (record as any)[key]
    if (expected && typeof expected === "object") {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) return false
    } else if (actual !== expected) {
      return false
    }
  }
  return true
}

function compareRecords<T extends BaseRecord>(left: T, right: T, orderBy?: string): number {
  if (!orderBy) return 0
  const a = (left as any)[orderBy]
  const b = (right as any)[orderBy]
  if (a === b) return 0
  return a > b ? 1 : -1
}

export class MemoryRepository<T extends BaseRecord> implements Repository<T> {
  private readonly records = new Map<string, T>()

  async findById(id: string): Promise<T | null> {
    const record = this.records.get(id)
    return record ? clone(record) : null
  }

  async findOne(where: Partial<T>): Promise<T | null> {
    for (const record of this.records.values()) {
      if (matches(record, where)) return clone(record)
    }
    return null
  }

  async findMany(where?: Partial<T>, query: RepositoryQuery = {}): Promise<T[]> {
    let items = [...this.records.values()].filter(record => matches(record, where))
    if (query.orderBy) {
      const direction = query.order === "desc" ? -1 : 1
      items = items.sort((left, right) => direction * compareRecords(left, right, query.orderBy))
    }
    const offset = Math.max(0, query.offset ?? 0)
    const limit = query.limit === undefined ? items.length : Math.max(0, query.limit)
    return items.slice(offset, offset + limit).map(clone)
  }

  async count(where?: Partial<T>): Promise<number> {
    return [...this.records.values()].filter(record => matches(record, where)).length
  }

  async create(data: Data<T>): Promise<T> {
    const now = new Date().toISOString()
    const record = {
      ...clone(data),
      id: data.id ?? crypto.randomUUID(),
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
    } as T
    this.records.set(record.id, record)
    return clone(record)
  }

  async update(id: string, patch: Partial<T>): Promise<T | null> {
    const current = this.records.get(id)
    if (!current) return null
    const next = {
      ...current,
      ...clone(patch),
      id,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    } as T
    this.records.set(id, next)
    return clone(next)
  }

  async compareAndSwap(id: string, expectedRevision: number, patch: Partial<T>): Promise<T | null> {
    const current = this.records.get(id)
    if (!current) return null
    if (((current as any).revision ?? 0) !== expectedRevision) return null
    return this.update(id, {...patch, revision: expectedRevision + 1} as Partial<T>)
  }

  async findOrCreate(
    where: Partial<T>,
    data: Data<T>,
  ): Promise<{record: T; created: boolean}> {
    // The lookup and the write are synchronous, so concurrent callers cannot
    // both observe an absent record before it is stored.
    for (const record of this.records.values()) {
      if (matches(record, where)) return {record: clone(record), created: false}
    }
    const now = new Date().toISOString()
    const record = {
      ...clone(data),
      id: data.id ?? crypto.randomUUID(),
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
    } as T
    this.records.set(record.id, record)
    return {record: clone(record), created: true}
  }

  async delete(id: string): Promise<boolean> {
    return this.records.delete(id)
  }

  async clear(): Promise<void> {
    this.records.clear()
  }

  snapshot(): Map<string, T> {
    return new Map([...this.records].map(([id, record]) => [id, clone(record)]))
  }

  restore(snapshot: Map<string, T>): void {
    this.records.clear()
    for (const [id, record] of snapshot) this.records.set(id, clone(record))
  }
}

/** Deterministic, dependency-free adapter for tests, demos and evaluations. */
export class MemoryAgentsAdapter implements AgentsAdapter {
  readonly name = "memory"
  readonly capabilities: CapabilityId[] = [...IMPLEMENTED_CAPABILITIES]
  readonly agents = new MemoryRepository<AgentDefinition>()
  readonly versions = new MemoryRepository<AgentVersion>()
  readonly runs = new MemoryRepository<AgentRun>()
  readonly steps = new MemoryRepository<AgentStep>()
  readonly tools = new MemoryRepository<ToolDefinition>()
  readonly invocations = new MemoryRepository<ToolInvocation>()
  readonly memories = new MemoryRepository<MemoryRecord>()
  readonly approvals = new MemoryRepository<ApprovalRequest>()
  readonly identities = new MemoryRepository<AgentIdentity>()
  readonly traces = new MemoryRepository<AgentTrace>()
  readonly replays = new MemoryRepository<AgentReplay>()
  readonly evals = new MemoryRepository<AgentEvalRun>()
  readonly handoffs = new MemoryRepository<AgentHandoff>()
  readonly delegations = new MemoryRepository<DelegationTokenRecord>()
  readonly mcpServers = new MemoryRepository<McpServerRegistration>()
  readonly mcpTools = new MemoryRepository<McpToolSnapshot>()
  readonly audits = new MemoryRepository<AuditRecord>()
  readonly legalHolds = new MemoryRepository<LegalHoldRecord>()
  readonly dsrRequests = new MemoryRepository<DsrRequestRecord>()
  readonly evalBaselines = new MemoryRepository<AgentEvalBaseline>()
  readonly outbox = new MemoryRepository<OutboxRecord>()
  readonly killSwitches = new MemoryRepository<DurableKillSwitchRecord>()
  readonly operations: AdapterOperationMatrix = {
    entities: Object.fromEntries([
      "agents", "versions", "runs", "steps", "tools", "invocations", "memories", "approvals",
      "identities", "traces", "replays", "evals", "handoffs", "delegations", "mcpServers", "mcpTools",
      "audits", "legalHolds", "dsrRequests", "evalBaselines", "outbox", "killSwitches",
    ].map(entity => [entity, ["findById", "findOne", "findMany", "count", "create", "update", "compareAndSwap", "findOrCreate", "delete", "clear"]])),
    uniqueConstraints: [["runs", "idempotencyKey"], ["versions", "agentId", "version"], ["outbox", "deduplicationKey"]],
    isolation: "process",
    transactional: true,
  }

  async transaction<T>(fn: (adapter: AgentsAdapter) => Promise<T>): Promise<T> {
    if (typeof structuredClone !== "function") return fn(this)
    const snapshot = {
      agents: this.agents.snapshot(),
      versions: this.versions.snapshot(),
      runs: this.runs.snapshot(),
      steps: this.steps.snapshot(),
      tools: this.tools.snapshot(),
      invocations: this.invocations.snapshot(),
      memories: this.memories.snapshot(),
      approvals: this.approvals.snapshot(),
      identities: this.identities.snapshot(),
      traces: this.traces.snapshot(),
      replays: this.replays.snapshot(),
      evals: this.evals.snapshot(),
      handoffs: this.handoffs.snapshot(),
      delegations: this.delegations.snapshot(),
      mcpServers: this.mcpServers.snapshot(),
      mcpTools: this.mcpTools.snapshot(),
      audits: this.audits.snapshot(),
      legalHolds: this.legalHolds.snapshot(),
      dsrRequests: this.dsrRequests.snapshot(),
      evalBaselines: this.evalBaselines.snapshot(),
      outbox: this.outbox.snapshot(),
      killSwitches: this.killSwitches.snapshot(),
    }
    try {
      return await fn(this)
    } catch (error) {
      this.agents.restore(snapshot.agents)
      this.versions.restore(snapshot.versions)
      this.runs.restore(snapshot.runs)
      this.steps.restore(snapshot.steps)
      this.tools.restore(snapshot.tools)
      this.invocations.restore(snapshot.invocations)
      this.memories.restore(snapshot.memories)
      this.approvals.restore(snapshot.approvals)
      this.identities.restore(snapshot.identities)
      this.traces.restore(snapshot.traces)
      this.replays.restore(snapshot.replays)
      this.evals.restore(snapshot.evals)
      this.handoffs.restore(snapshot.handoffs)
      this.delegations.restore(snapshot.delegations)
      this.mcpServers.restore(snapshot.mcpServers)
      this.mcpTools.restore(snapshot.mcpTools)
      this.audits.restore(snapshot.audits)
      this.legalHolds.restore(snapshot.legalHolds)
      this.dsrRequests.restore(snapshot.dsrRequests)
      this.evalBaselines.restore(snapshot.evalBaselines)
      this.outbox.restore(snapshot.outbox)
      this.killSwitches.restore(snapshot.killSwitches)
      throw error
    }
  }
}
