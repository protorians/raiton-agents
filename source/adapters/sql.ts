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
import {CANONICAL_ENTITIES, type EntityDefinition} from "../persistence/model.ts"

export type SqlDialect = "postgres" | "mysql" | "sqlite"

export interface SqlDriver {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
  execute(sql: string, params?: unknown[]): Promise<number>
  transaction?<T>(fn: (driver: SqlDriver) => Promise<T>): Promise<T>
}

export interface SqlAgentsAdapterOptions {
  dialect?: SqlDialect
  tablePrefix?: string
  now?: () => number
  id?: () => string
}

type Data<T extends BaseRecord> = Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id" | "createdAt" | "updatedAt">>

const ENTITIES = Object.fromEntries(CANONICAL_ENTITIES.map(entity => [entity.entity, entity])) as Record<string, EntityDefinition>

function camel(name: string): string {
  return name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

function quote(dialect: SqlDialect, identifier: string): string {
  return dialect === "mysql" ? `\`${identifier}\`` : `"${identifier}"`
}

function placeholder(dialect: SqlDialect, index: number): string {
  return dialect === "postgres" ? `$${index}` : "?"
}

function columnMap(entity: EntityDefinition): {byField: Record<string, string>; byColumn: Record<string, string>} {
  const byField: Record<string, string> = {}
  const byColumn: Record<string, string> = {}
  for (const column of entity.columns) {
    byField[camel(column.name)] = column.name
    byColumn[column.name] = camel(column.name)
  }
  return {byField, byColumn}
}

function isJson(entity: EntityDefinition, field: string): boolean {
  const column = entity.columns.find(item => camel(item.name) === field)
  return column?.type === "json"
}

function isBoolean(entity: EntityDefinition, field: string): boolean {
  const column = entity.columns.find(item => camel(item.name) === field)
  return column?.type === "boolean"
}

class SqlRepository<T extends BaseRecord> implements Repository<T> {
  private readonly table: string
  private readonly map: {byField: Record<string, string>; byColumn: Record<string, string>}

  constructor(
    private readonly driver: SqlDriver,
    private readonly entity: EntityDefinition,
    private readonly options: Required<Pick<SqlAgentsAdapterOptions, "dialect" | "tablePrefix" | "now" | "id">>,
  ) {
    this.table = `${options.tablePrefix}${entity.table}`
    this.map = columnMap(entity)
  }

  private rowToRecord(row: Record<string, unknown>): T {
    const record: Record<string, unknown> = {}
    for (const [column, field] of Object.entries(this.map.byColumn)) {
      if (!(column in row)) continue
      record[field] = this.decode(field, row[column])
    }
    return record as T
  }

  private decode(field: string, value: unknown): unknown {
    if (value === null || value === undefined) return null
    if (isJson(this.entity, field) && typeof value === "string") {
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    }
    if (isBoolean(this.entity, field)) return value === true || value === 1 || value === "1" || value === "true"
    return value
  }

  private encode(field: string, value: unknown): unknown {
    if (value === undefined) return undefined
    if (isJson(this.entity, field) && value !== null && typeof value === "object") return JSON.stringify(value)
    if (isBoolean(this.entity, field)) return this.options.dialect === "sqlite" ? (value ? 1 : 0) : Boolean(value)
    return value
  }

  private whereClause(where?: Partial<T>): {sql: string; params: unknown[]} {
    const conditions: string[] = []
    const params: unknown[] = []
    let index = 1
    for (const [field, value] of Object.entries(where ?? {})) {
      if (value === undefined) continue
      const column = this.map.byField[field]
      if (!column) continue
      if (value === null) {
        conditions.push(`${quote(this.options.dialect, column)} IS NULL`)
        continue
      }
      conditions.push(`${quote(this.options.dialect, column)} = ${placeholder(this.options.dialect, index)}`)
      params.push(this.encode(field, value))
      index += 1
    }
    return {sql: conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "", params}
  }

  async findById(id: string): Promise<T | null> {
    const rows = await this.driver.query<Record<string, unknown>>(
      `SELECT * FROM ${quote(this.options.dialect, this.table)} WHERE ${quote(this.options.dialect, "id")} = ${placeholder(this.options.dialect, 1)} LIMIT 1`,
      [id],
    )
    return rows[0] ? this.rowToRecord(rows[0]) : null
  }

  async findOne(where: Partial<T>): Promise<T | null> {
    const clause = this.whereClause(where)
    const rows = await this.driver.query<Record<string, unknown>>(
      `SELECT * FROM ${quote(this.options.dialect, this.table)}${clause.sql} LIMIT 1`,
      clause.params,
    )
    return rows[0] ? this.rowToRecord(rows[0]) : null
  }

  async findMany(where?: Partial<T>, query: RepositoryQuery = {}): Promise<T[]> {
    const clause = this.whereClause(where)
    let sql = `SELECT * FROM ${quote(this.options.dialect, this.table)}${clause.sql}`
    if (query.orderBy) {
      const column = this.map.byField[query.orderBy]
      if (column) sql += ` ORDER BY ${quote(this.options.dialect, column)} ${query.order === "desc" ? "DESC" : "ASC"}`
    }
    const params = [...clause.params]
    if (query.limit !== undefined) {
      sql += ` LIMIT ${placeholder(this.options.dialect, params.length + 1)}`
      params.push(Math.max(0, query.limit))
    }
    if (query.offset !== undefined) {
      sql += ` OFFSET ${placeholder(this.options.dialect, params.length + 1)}`
      params.push(Math.max(0, query.offset))
    }
    const rows = await this.driver.query<Record<string, unknown>>(sql, params)
    return rows.map(row => this.rowToRecord(row))
  }

  async count(where?: Partial<T>): Promise<number> {
    const clause = this.whereClause(where)
    const rows = await this.driver.query<{count: unknown}>(`SELECT COUNT(*) AS count FROM ${quote(this.options.dialect, this.table)}${clause.sql}`, clause.params)
    return Number(rows[0]?.count ?? 0)
  }

  async create(data: Data<T>): Promise<T> {
    const now = new Date(this.options.now()).toISOString()
    const record = {
      ...data,
      id: data.id ?? this.options.id(),
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
    } as Record<string, unknown>
    const columns: string[] = []
    const params: unknown[] = []
    for (const [field, value] of Object.entries(record)) {
      if (value === undefined) continue
      const column = this.map.byField[field]
      if (!column) continue
      columns.push(quote(this.options.dialect, column))
      params.push(this.encode(field, value))
    }
    const placeholders = params.map((_, index) => placeholder(this.options.dialect, index + 1))
    await this.driver.execute(
      `INSERT INTO ${quote(this.options.dialect, this.table)} (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`,
      params,
    )
    const created = await this.findById(String(record.id))
    if (!created) throw new Error(`Insertion ${this.entity.entity} introuvable après écriture.`)
    return created
  }

  async update(id: string, patch: Partial<T>): Promise<T | null> {
    const current = await this.findById(id)
    if (!current) return null
    const sets: string[] = []
    const params: unknown[] = []
    let index = 1
    for (const [field, value] of Object.entries(patch)) {
      if (value === undefined || field === "id" || field === "createdAt") continue
      const column = this.map.byField[field]
      if (!column) continue
      sets.push(`${quote(this.options.dialect, column)} = ${placeholder(this.options.dialect, index)}`)
      params.push(this.encode(field, value))
      index += 1
    }
    if (!sets.some(set => set.startsWith(quote(this.options.dialect, "updated_at")))) {
      sets.push(`${quote(this.options.dialect, "updated_at")} = ${placeholder(this.options.dialect, index)}`)
      params.push(new Date(this.options.now()).toISOString())
      index += 1
    }
    params.push(id)
    await this.driver.execute(
      `UPDATE ${quote(this.options.dialect, this.table)} SET ${sets.join(", ")} WHERE ${quote(this.options.dialect, "id")} = ${placeholder(this.options.dialect, index)}`,
      params,
    )
    return this.findById(id)
  }

  async compareAndSwap(id: string, expectedRevision: number, patch: Partial<T>): Promise<T | null> {
    const revisionColumn = this.map.byField["revision"]
    if (!revisionColumn) return null
    const current = await this.findById(id)
    if (!current) return null
    if (((current as any).revision ?? 0) !== expectedRevision) return null
    const sets: string[] = []
    const params: unknown[] = []
    let index = 1
    for (const [field, value] of Object.entries({...patch, revision: expectedRevision + 1})) {
      if (value === undefined || field === "id" || field === "createdAt") continue
      const column = this.map.byField[field]
      if (!column) continue
      sets.push(`${quote(this.options.dialect, column)} = ${placeholder(this.options.dialect, index)}`)
      params.push(this.encode(field, value))
      index += 1
    }
    sets.push(`${quote(this.options.dialect, "updated_at")} = ${placeholder(this.options.dialect, index)}`)
    params.push(new Date(this.options.now()).toISOString())
    index += 1
    params.push(id, expectedRevision)
    const affected = await this.driver.execute(
      `UPDATE ${quote(this.options.dialect, this.table)} SET ${sets.join(", ")} WHERE ${quote(this.options.dialect, "id")} = ${placeholder(this.options.dialect, index)} AND ${quote(this.options.dialect, revisionColumn)} = ${placeholder(this.options.dialect, index + 1)}`,
      params,
    )
    return affected > 0 ? this.findById(id) : null
  }

  async findOrCreate(where: Partial<T>, data: Data<T>): Promise<{record: T; created: boolean}> {
    const existing = await this.findOne(where)
    if (existing) return {record: existing, created: false}
    try {
      return {record: await this.create(data), created: true}
    } catch (error) {
      // A concurrent writer won the race and hit the unique constraint.
      const raced = await this.findOne(where)
      if (raced) return {record: raced, created: false}
      throw error
    }
  }

  async delete(id: string): Promise<boolean> {
    const affected = await this.driver.execute(
      `DELETE FROM ${quote(this.options.dialect, this.table)} WHERE ${quote(this.options.dialect, "id")} = ${placeholder(this.options.dialect, 1)}`,
      [id],
    )
    return affected > 0
  }

  async clear(): Promise<void> {
    await this.driver.execute(`DELETE FROM ${quote(this.options.dialect, this.table)}`)
  }
}

/**
 * Reference SQL adapter. It owns no database client and imports no ORM: the
 * host injects a driver that implements the tiny query/execute contract.
 */
export class SqlAgentsAdapter implements AgentsAdapter {
  readonly name = "sql-reference"
  readonly capabilities: CapabilityId[] = [...IMPLEMENTED_CAPABILITIES]
  readonly agents: Repository<AgentDefinition>
  readonly versions: Repository<AgentVersion>
  readonly runs: Repository<AgentRun>
  readonly steps: Repository<AgentStep>
  readonly tools: Repository<ToolDefinition>
  readonly invocations: Repository<ToolInvocation>
  readonly memories: Repository<MemoryRecord>
  readonly approvals: Repository<ApprovalRequest>
  readonly identities: Repository<AgentIdentity>
  readonly traces: Repository<AgentTrace>
  readonly replays: Repository<AgentReplay>
  readonly evals: Repository<AgentEvalRun>
  readonly handoffs: Repository<AgentHandoff>
  readonly delegations: Repository<DelegationTokenRecord>
  readonly mcpServers: Repository<McpServerRegistration>
  readonly mcpTools: Repository<McpToolSnapshot>
  readonly audits: Repository<AuditRecord>
  readonly legalHolds: Repository<LegalHoldRecord>
  readonly dsrRequests: Repository<DsrRequestRecord>
  readonly evalBaselines: Repository<AgentEvalBaseline>
  readonly outbox: Repository<OutboxRecord>
  readonly killSwitches: Repository<DurableKillSwitchRecord>
  readonly operations: AdapterOperationMatrix = {
    entities: Object.fromEntries([
      "agents", "versions", "runs", "steps", "tools", "invocations", "memories", "approvals",
      "identities", "traces", "replays", "evals", "handoffs", "delegations", "mcpServers", "mcpTools",
      "audits", "legalHolds", "dsrRequests", "evalBaselines", "outbox", "killSwitches",
    ].map(entity => [entity, ["findById", "findOne", "findMany", "count", "create", "update", "compareAndSwap", "findOrCreate", "delete", "clear"]])),
    uniqueConstraints: [["runs", "idempotencyKey"], ["versions", "agentId", "version"], ["outbox", "deduplicationKey"]],
    isolation: "read-committed",
    transactional: true,
  }

  constructor(private readonly driver: SqlDriver, options: SqlAgentsAdapterOptions = {}) {
    const resolved = {
      dialect: options.dialect ?? "postgres",
      tablePrefix: options.tablePrefix ?? "",
      now: options.now ?? (() => Date.now()),
      id: options.id ?? (() => crypto.randomUUID()),
    }
    const repo = <T extends BaseRecord>(entity: string) =>
      new SqlRepository<T>(driver, ENTITIES[entity], resolved)
    this.agents = repo<AgentDefinition>("AgentDefinition")
    this.versions = repo<AgentVersion>("AgentVersion")
    this.runs = repo<AgentRun>("AgentRun")
    this.steps = repo<AgentStep>("AgentStep")
    this.tools = repo<ToolDefinition>("ToolDefinition")
    this.invocations = repo<ToolInvocation>("ToolInvocation")
    this.memories = repo<MemoryRecord>("MemoryRecord")
    this.approvals = repo<ApprovalRequest>("ApprovalRequest")
    this.identities = repo<AgentIdentity>("AgentIdentity")
    this.traces = repo<AgentTrace>("AgentTrace")
    this.replays = repo<AgentReplay>("AgentReplay")
    this.evals = repo<AgentEvalRun>("AgentEvalRun")
    this.handoffs = repo<AgentHandoff>("AgentHandoff")
    this.delegations = repo<DelegationTokenRecord>("DelegationToken")
    this.mcpServers = repo<McpServerRegistration>("McpServer")
    this.mcpTools = repo<McpToolSnapshot>("McpTool")
    this.audits = repo<AuditRecord>("AuditRecord")
    this.legalHolds = repo<LegalHoldRecord>("LegalHold")
    this.dsrRequests = repo<DsrRequestRecord>("DsrRequest")
    this.evalBaselines = repo<AgentEvalBaseline>("EvalBaseline")
    this.outbox = repo<OutboxRecord>("Outbox")
    this.killSwitches = repo<DurableKillSwitchRecord>("KillSwitch")
  }

  async transaction<T>(fn: (adapter: AgentsAdapter) => Promise<T>): Promise<T> {
    if (this.driver.transaction) return this.driver.transaction(() => fn(this))
    return fn(this)
  }
}

export function createSqlAgentsAdapter(driver: SqlDriver, options: SqlAgentsAdapterOptions = {}): SqlAgentsAdapter {
  return new SqlAgentsAdapter(driver, options)
}
