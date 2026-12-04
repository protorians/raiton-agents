import type {
  AgentEvalRun,
  AgentHandoff,
  AgentReplay,
  AgentRun,
  AgentStep,
  AgentTrace,
  AgentsAdapter,
  ApprovalRequest,
  DataClassification,
  DelegationTokenRecord,
  DsrProof,
  DsrRequestRecord,
  GovernanceConfig,
  JsonObject,
  LegalHoldRecord,
  MemoryRecord,
  OutboxRecord,
  Repository,
  RetentionEntity,
  ToolInvocation,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {MemoryRepository} from "./adapters/memory.ts"
import type {AuditService} from "./audit.ts"
import {hashValue, redactValue} from "./utils/redact.ts"

export interface GovernanceHooks {
  vault?: {
    encrypt?: (value: unknown) => unknown
    sign?: (value: unknown) => string
    destroy?: (value: unknown) => void
  }
  compliance?: {
    notify?: (event: {kind: string; subjectId: string; detail: Record<string, unknown>}) => void | Promise<void>
  }
}

export interface RetentionMatrixEntry {
  entity: RetentionEntity
  classification: DataClassification
  retentionDays: number
  purge: "cascade" | "manual" | "none"
  legalHold: boolean
  description: string
}

export interface RetentionResult {
  removed: number
  byEntity: Record<string, number>
  held: number
  proofHash: string
  purgedAt: string
}

export interface DsrOutcome {
  request: DsrRequestRecord
  payload?: Record<string, unknown>
}

const CLASSIFICATION: Record<RetentionEntity, DataClassification> = {
  agents: "internal",
  versions: "internal",
  runs: "confidential",
  steps: "confidential",
  traces: "confidential",
  invocations: "confidential",
  memories: "personal",
  approvals: "confidential",
  replays: "confidential",
  evals: "internal",
  handoffs: "confidential",
  delegations: "confidential",
  audits: "internal",
}

const PURGE: Record<RetentionEntity, RetentionMatrixEntry["purge"]> = {
  agents: "none",
  versions: "none",
  runs: "cascade",
  steps: "cascade",
  traces: "cascade",
  invocations: "cascade",
  memories: "cascade",
  approvals: "cascade",
  replays: "cascade",
  evals: "cascade",
  handoffs: "cascade",
  delegations: "cascade",
  audits: "manual",
}

export class GovernanceService {
  private readonly legalHoldsFallback = new MemoryRepository<LegalHoldRecord>()
  private readonly dsrFallback = new MemoryRepository<DsrRequestRecord>()

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: GovernanceConfig,
    private readonly options: {audit?: AuditService; hooks?: GovernanceHooks; now?: () => number} = {},
  ) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private iso(): string {
    return new Date(this.now()).toISOString()
  }

  private legalHolds(): Repository<LegalHoldRecord> {
    return this.adapter.legalHolds ?? this.legalHoldsFallback
  }

  private dsrRequests(): Repository<DsrRequestRecord> {
    return this.adapter.dsrRequests ?? this.dsrFallback
  }

  retentionMatrix(): RetentionMatrixEntry[] {
    return (Object.keys(this.config.retentionDays) as RetentionEntity[]).map(entity => ({
      entity,
      classification: CLASSIFICATION[entity],
      retentionDays: this.config.retentionDays[entity],
      purge: PURGE[entity],
      legalHold: this.config.legalHold,
      description: `Rétention ${entity} (${CLASSIFICATION[entity]})`,
    }))
  }

  residencyFor(tenantId?: string | null): string {
    if (tenantId && this.config.residencyByTenant?.[tenantId]) return this.config.residencyByTenant[tenantId]
    return this.config.residency
  }

  async placeLegalHold(input: {
    scope: LegalHoldRecord["scope"]
    targetId?: string | null
    tenantId?: string | null
    principalId?: string | null
    reason: string
    createdBy?: string | null
  }): Promise<LegalHoldRecord> {
    if (!this.config.enabled) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "governance.enabled"})
    }
    if (!this.config.legalHold) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "governance.legalHold"})
    }
    const record = await this.legalHolds().create({
      scope: input.scope,
      targetId: input.targetId ?? null,
      tenantId: input.tenantId ?? null,
      principalId: input.principalId ?? null,
      reason: input.reason,
      createdBy: input.createdBy ?? null,
      releasedAt: null,
      releasedBy: null,
    } as any)
    await this.options.audit?.safeAppend({
      action: "legal-hold.placed",
      subjectType: "legal-hold",
      subjectId: record.id,
      outcome: "success",
      tenantId: record.tenantId ?? null,
      actorId: record.createdBy ?? null,
      metadata: {scope: record.scope, reason: record.reason},
    })
    await this.options.hooks?.compliance?.notify?.({
      kind: "legal-hold.placed",
      subjectId: record.id,
      detail: {scope: record.scope, tenantId: record.tenantId ?? null},
    })
    return record
  }

  async releaseLegalHold(id: string, releasedBy?: string | null): Promise<LegalHoldRecord> {
    const record = await this.legalHolds().findById(id)
    if (!record) throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "legalHold", id})
    const updated = await this.legalHolds().update(id, {releasedAt: this.iso(), releasedBy: releasedBy ?? null})
    await this.options.audit?.safeAppend({
      action: "legal-hold.released",
      subjectType: "legal-hold",
      subjectId: id,
      outcome: "success",
      tenantId: record.tenantId ?? null,
      actorId: releasedBy ?? null,
      metadata: {},
    })
    return updated ?? record
  }

  async legalHoldsFor(filter: {tenantId?: string | null; principalId?: string | null} = {}): Promise<LegalHoldRecord[]> {
    const records = await this.legalHolds().findMany()
    return records.filter(record => {
      if (record.releasedAt) return false
      if (record.scope === "all") return true
      if (filter.tenantId !== undefined && record.tenantId != null && record.tenantId !== filter.tenantId) return false
      if (filter.principalId !== undefined && record.principalId != null && record.principalId !== filter.principalId) return false
      return true
    })
  }

  async isHeld(filter: {tenantId?: string | null; principalId?: string | null}): Promise<LegalHoldRecord | null> {
    const holds = await this.legalHoldsFor(filter)
    return holds[0] ?? null
  }

  private repo(entity: RetentionEntity): Repository<any> | null {
    const map: Record<RetentionEntity, keyof AgentsAdapter> = {
      agents: "agents",
      versions: "versions",
      runs: "runs",
      steps: "steps",
      traces: "traces",
      invocations: "invocations",
      memories: "memories",
      approvals: "approvals",
      replays: "replays",
      evals: "evals",
      handoffs: "handoffs",
      delegations: "delegations",
      audits: "audits",
    }
    const repo = (this.adapter as any)[map[entity]]
    return repo ?? null
  }

  /** Purge expired data with a verifiable proof. Legal hold always wins. */
  async purge(now = this.now()): Promise<RetentionResult> {
    if (!this.config.enabled) return {removed: 0, byEntity: {}, held: 0, proofHash: hashValue({removed: 0}), purgedAt: this.iso()}
    const byEntity: Record<string, number> = {}
    let removed = 0
    let held = 0
    const holds = (await this.legalHolds().findMany()).filter(hold => !hold.releasedAt)
    const isHeld = (tenantId: string | null, principalId: string | null): boolean => holds.some(hold => {
      if (hold.scope === "all") return true
      if (hold.tenantId != null && tenantId != null && hold.tenantId !== tenantId) return false
      if (hold.principalId != null && principalId != null && hold.principalId !== principalId) return false
      return true
    })
    for (const entry of this.retentionMatrix()) {
      if (entry.retentionDays <= 0 || entry.purge === "none") continue
      const repo = this.repo(entry.entity)
      if (!repo) continue
      const cutoff = now - entry.retentionDays * 86_400_000
      const records = await repo.findMany()
      for (const record of records) {
        if (Date.parse(record.createdAt) >= cutoff) continue
        const tenantId = record.tenantId ?? null
        const principalId = record.principalId ?? null
        if (isHeld(tenantId, principalId)) {
          held += 1
          continue
        }
        await repo.delete(record.id)
        this.options.hooks?.vault?.destroy?.({entity: entry.entity, id: record.id})
        removed += 1
        byEntity[entry.entity] = (byEntity[entry.entity] ?? 0) + 1
      }
    }
    const proofHash = hashValue({byEntity, removed, held, purgedAt: this.iso()})
    await this.options.audit?.safeAppend({
      action: "retention.purged",
      subjectType: "retention",
      subjectId: proofHash,
      outcome: "success",
      metadata: {removed, held, byEntity, proofHash},
    })
    await this.options.hooks?.compliance?.notify?.({kind: "retention.purged", subjectId: proofHash, detail: {removed, held}})
    return {removed, byEntity, held, proofHash, purgedAt: this.iso()}
  }

  private subjectTokens(principalId: string): string[] {
    return [principalId, `${this.config.anonymizePrefix}-${hashValue(principalId).slice(0, 12)}`]
  }

  private async runsForSubject(principalId: string, tenantId?: string | null): Promise<AgentRun[]> {
    const seen = new Map<string, AgentRun>()
    for (const token of this.subjectTokens(principalId)) {
      const runs = await this.adapter.runs.findMany({
        principalId: token,
        ...(tenantId !== undefined ? {tenantId} : {}),
      } as Partial<AgentRun>)
      for (const run of runs) seen.set(run.id, run)
    }
    return [...seen.values()]
  }

  private async memoriesForSubject(principalId: string, tenantId?: string | null): Promise<MemoryRecord[]> {
    const seen = new Map<string, MemoryRecord>()
    for (const token of this.subjectTokens(principalId)) {
      const records = await this.adapter.memories.findMany({
        principalId: token,
        ...(tenantId !== undefined ? {tenantId} : {}),
      } as Partial<MemoryRecord>)
      for (const record of records) seen.set(record.id, record)
    }
    return [...seen.values()]
  }

  private async runIdsFor(principalId: string, tenantId?: string | null): Promise<Set<string>> {
    return new Set((await this.runsForSubject(principalId, tenantId)).map(run => run.id))
  }

  async exportSubject(input: {principalId: string; tenantId?: string | null; requestedBy?: string | null}): Promise<DsrOutcome> {
    const runIds = await this.runIdsFor(input.principalId, input.tenantId)
    const runs = await this.runsForSubject(input.principalId, input.tenantId)
    const steps = (await this.adapter.steps.findMany()).filter((step: AgentStep) => runIds.has(step.runId))
    const traces = (await this.adapter.traces.findMany()).filter((trace: AgentTrace) => runIds.has(trace.runId))
    const invocations = (await this.adapter.invocations.findMany()).filter((invocation: ToolInvocation) => runIds.has(invocation.runId))
    const approvals = (await this.adapter.approvals.findMany()).filter((approval: ApprovalRequest) => runIds.has(approval.runId))
    const replays = (await this.adapter.replays.findMany()).filter((replay: AgentReplay) => runIds.has(replay.runId))
    const memories = await this.memoriesForSubject(input.principalId, input.tenantId)
    const handoffs = (await this.adapter.handoffs.findMany()).filter((handoff: AgentHandoff) =>
      runIds.has(handoff.parentRunId) || runIds.has(handoff.childRunId))
    const delegations = await this.adapter.delegations.findMany({
      subjectId: input.principalId,
      ...(input.tenantId !== undefined ? {tenantId: input.tenantId} : {}),
    } as Partial<DelegationTokenRecord>)
    const payload = {
      subject: {principalId: input.principalId, tenantId: input.tenantId ?? null},
      runs: runs.map(run => redactValue(run)),
      steps: steps.map(step => redactValue(step)),
      traces: traces.map(trace => redactValue(trace)),
      invocations: invocations.map(invocation => redactValue(invocation)),
      approvals: approvals.map(approval => redactValue(approval)),
      replays: replays.map(replay => redactValue(replay)),
      memories: memories.map(memory => redactValue(memory)),
      handoffs: handoffs.map(handoff => redactValue(handoff)),
      delegations: delegations.map(delegation => redactValue(delegation)),
    }
    const proof: DsrProof[] = Object.entries(payload)
      .filter(([key]) => key !== "subject")
      .map(([entity, value]) => ({entity, deleted: 0, anonymized: 0, retained: Array.isArray(value) ? value.length : 0}))
    return this.persistDsr("export", input, proof, "completed", payload)
  }

  async deleteSubject(input: {principalId: string; tenantId?: string | null; requestedBy?: string | null}): Promise<DsrOutcome> {
    const hold = await this.isHeld({tenantId: input.tenantId, principalId: input.principalId})
    if (hold) {
      return this.persistDsr("delete", input, [], "refused", undefined, `legal-hold:${hold.id}`)
    }
    const runIds = await this.runIdsFor(input.principalId, input.tenantId)
    const proofs: DsrProof[] = []
    const deleteByRun = async (entity: string, repo: Repository<any>, field = "runId") => {
      let deleted = 0
      const records = await repo.findMany()
      for (const record of records) {
        if (!runIds.has(record[field])) continue
        await repo.delete(record.id)
        this.options.hooks?.vault?.destroy?.({entity, id: record.id})
        deleted += 1
      }
      proofs.push({entity, deleted, anonymized: 0, retained: 0})
    }
    const runs = await this.runsForSubject(input.principalId, input.tenantId)
    proofs.push({entity: "runs", deleted: runs.length, anonymized: 0, retained: 0})
    await deleteByRun("steps", this.adapter.steps)
    await deleteByRun("traces", this.adapter.traces)
    await deleteByRun("invocations", this.adapter.invocations)
    await deleteByRun("approvals", this.adapter.approvals)
    await deleteByRun("replays", this.adapter.replays)
    let handoffsDeleted = 0
    for (const handoff of await this.adapter.handoffs.findMany()) {
      if (!runIds.has(handoff.parentRunId) && !runIds.has(handoff.childRunId)) continue
      await this.adapter.handoffs.delete(handoff.id)
      handoffsDeleted += 1
    }
    proofs.push({entity: "handoffs", deleted: handoffsDeleted, anonymized: 0, retained: 0})
    for (const run of runs) {
      await this.adapter.runs.delete(run.id)
      this.options.hooks?.vault?.destroy?.({entity: "runs", id: run.id})
    }

    const memories = await this.memoriesForSubject(input.principalId, input.tenantId)
    for (const memory of memories) {
      await this.adapter.memories.delete(memory.id)
      this.options.hooks?.vault?.destroy?.({entity: "memories", id: memory.id})
    }
    proofs.push({entity: "memories", deleted: memories.length, anonymized: 0, retained: 0})

    const delegations = await this.adapter.delegations.findMany({
      subjectId: input.principalId,
      ...(input.tenantId !== undefined ? {tenantId: input.tenantId} : {}),
    } as Partial<DelegationTokenRecord>)
    for (const delegation of delegations) {
      await this.adapter.delegations.delete(delegation.id)
      this.options.hooks?.vault?.destroy?.({entity: "delegations", id: delegation.id})
    }
    proofs.push({entity: "delegations", deleted: delegations.length, anonymized: 0, retained: 0})

    const evals = await this.adapter.evals.findMany(
      input.tenantId !== undefined ? {tenantId: input.tenantId} as Partial<AgentEvalRun> : undefined,
    )
    // Evaluations are tenant-scoped and contain no principal identifier: retain
    // them but record the count so the proof is explicit.
    proofs.push({entity: "evals", deleted: 0, anonymized: 0, retained: evals.length})
    return this.persistDsr("delete", input, proofs, "completed")
  }

  async anonymizeSubject(input: {principalId: string; tenantId?: string | null; requestedBy?: string | null}): Promise<DsrOutcome> {
    const hold = await this.isHeld({tenantId: input.tenantId, principalId: input.principalId})
    if (hold) {
      return this.persistDsr("anonymize", input, [], "refused", undefined, `legal-hold:${hold.id}`)
    }
    const token = `${this.config.anonymizePrefix}-${hashValue(input.principalId).slice(0, 12)}`
    const proofs: DsrProof[] = []
    const runs = await this.runsForSubject(input.principalId, input.tenantId)
    const runIds = new Set(runs.map(run => run.id))
    for (const run of runs) {
      await this.adapter.runs.update(run.id, {principalId: token, actorId: token, goal: "[anonymisé]", input: {}})
    }
    proofs.push({entity: "runs", deleted: 0, anonymized: runs.length, retained: 0})
    let steps = 0
    for (const step of await this.adapter.steps.findMany()) {
      if (!runIds.has(step.runId)) continue
      await this.adapter.steps.update(step.id, {content: "[anonymisé]", toolArgs: null, toolResult: "[anonymisé]"})
      steps += 1
    }
    proofs.push({entity: "steps", deleted: 0, anonymized: steps, retained: 0})
    const memories = await this.memoriesForSubject(input.principalId, input.tenantId)
    for (const memory of memories) {
      await this.adapter.memories.update(memory.id, {principalId: token, content: "[anonymisé]"})
    }
    proofs.push({entity: "memories", deleted: 0, anonymized: memories.length, retained: 0})
    return this.persistDsr("anonymize", input, proofs, "completed")
  }

  private async persistDsr(
    kind: DsrRequestRecord["kind"],
    input: {principalId: string; tenantId?: string | null; requestedBy?: string | null},
    proof: DsrProof[],
    status: DsrRequestRecord["status"],
    payload?: Record<string, unknown>,
    reason?: string,
  ): Promise<DsrOutcome> {
    const hash = hashValue({kind, principalId: input.principalId, tenantId: input.tenantId ?? null, proof, status})
    const signature = this.options.hooks?.vault?.sign?.({hash}) ?? null
    const record = await this.dsrRequests().create({
      kind,
      tenantId: input.tenantId ?? null,
      principalId: input.principalId,
      status,
      requestedBy: input.requestedBy ?? null,
      proof,
      hash,
      reason: reason ?? null,
    } as any)
    await this.options.audit?.safeAppend({
      action: `dsr.${kind}`,
      subjectType: "dsr",
      subjectId: record.id,
      outcome: status === "completed" ? "success" : "refused",
      tenantId: input.tenantId ?? null,
      actorId: input.requestedBy ?? null,
      metadata: {hash, proof: JSON.parse(JSON.stringify(proof)) as JsonObject, ...(reason ? {reason} : {}), ...(signature ? {signature} : {})},
    })
    await this.options.hooks?.compliance?.notify?.({
      kind: `dsr.${kind}`,
      subjectId: record.id,
      detail: {status, hash},
    })
    return {request: record, ...(payload ? {payload} : {})}
  }

  async listHolds(tenantId?: string | null): Promise<LegalHoldRecord[]> {
    return this.legalHolds().findMany(tenantId !== undefined ? {tenantId} as Partial<LegalHoldRecord> : undefined)
  }

  async listDsr(tenantId?: string | null): Promise<DsrRequestRecord[]> {
    return this.dsrRequests().findMany(tenantId !== undefined ? {tenantId} as Partial<DsrRequestRecord> : undefined, {orderBy: "createdAt", order: "desc"})
  }

  async pendingOutbox(): Promise<OutboxRecord[]> {
    return this.adapter.outbox
      ? this.adapter.outbox.findMany({status: "pending"} as Partial<OutboxRecord>, {orderBy: "createdAt", order: "asc"})
      : []
  }
}
