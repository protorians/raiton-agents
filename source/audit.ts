import type {
  AgentsAdapter,
  AuditRecord,
  JsonObject,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {MemoryRepository} from "./adapters/memory.ts"
import {hashValue, redactValue} from "./utils/redact.ts"

export const AUDIT_GENESIS = "0".repeat(64)

export interface AuditAppendInput {
  action: string
  subjectType: string
  subjectId?: string | null
  outcome?: AuditRecord["outcome"]
  tenantId?: string | null
  actorId?: string | null
  metadata?: JsonObject
}

export interface AuditVerification {
  valid: boolean
  records: number
  head: string
  brokenAt?: number | null
  reason?: string | null
}

export interface AuditExport {
  module: "@raiton/agents"
  generatedAt: string
  algorithm: "sha256"
  chain: "linear-previous-hash"
  records: AuditRecord[]
  head: string
  count: number
}

/**
 * Append-only, hash-chained audit trail. Every record commits to the previous
 * one; rewriting or deleting a record breaks the chain and is reported as
 * `AGENT-5010_AUDIT_CHAIN_BROKEN`.
 */
export class AuditService {
  private readonly fallback = new MemoryRepository<AuditRecord>()
  private tail: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly options: {now?: () => number; enabled?: boolean} = {},
  ) {}

  private get enabled(): boolean {
    return this.options.enabled !== false
  }

  private repo() {
    return this.adapter.audits ?? this.fallback
  }

  private iso(): string {
    return new Date(this.options.now?.() ?? Date.now()).toISOString()
  }

  private fingerprint(input: AuditAppendInput): string {
    return hashValue({
      action: input.action,
      subjectType: input.subjectType,
      subjectId: input.subjectId ?? null,
      outcome: input.outcome ?? "success",
      tenantId: input.tenantId ?? null,
      actorId: input.actorId ?? null,
      metadata: redactValue(input.metadata ?? {}),
    })
  }

  async append(input: AuditAppendInput): Promise<AuditRecord> {
    const run = this.tail.then(() => this.appendInternal(input))
    this.tail = run.catch(() => undefined)
    return run
  }

  private async appendInternal(input: AuditAppendInput): Promise<AuditRecord> {
    if (!this.enabled) {
      return {
        id: "disabled",
        createdAt: this.iso(),
        updatedAt: this.iso(),
        sequence: 0,
        action: input.action,
        subjectType: input.subjectType,
        subjectId: input.subjectId ?? null,
        outcome: input.outcome ?? "success",
        tenantId: input.tenantId ?? null,
        actorId: input.actorId ?? null,
        payloadHash: this.fingerprint(input),
        metadata: redactValue(input.metadata ?? {}) as JsonObject,
        previousHash: AUDIT_GENESIS,
        hash: AUDIT_GENESIS,
      }
    }
    const previous = await this.head()
    const payloadHash = this.fingerprint(input)
    const sequence = (previous?.sequence ?? 0) + 1
    const previousHash = previous?.hash ?? AUDIT_GENESIS
    const record = {
      sequence,
      action: input.action,
      subjectType: input.subjectType,
      subjectId: input.subjectId ?? null,
      outcome: input.outcome ?? "success",
      tenantId: input.tenantId ?? null,
      actorId: input.actorId ?? null,
      payloadHash,
      metadata: redactValue(input.metadata ?? {}) as JsonObject,
      previousHash,
      hash: hashValue({sequence, action: input.action, payloadHash, previousHash}),
    }
    return this.repo().create(record as any)
  }

  /** Never breaks a business run: returns `null` when audit storage is down. */
  async safeAppend(input: AuditAppendInput): Promise<AuditRecord | null> {
    try {
      return await this.append(input)
    } catch {
      return null
    }
  }

  async head(): Promise<AuditRecord | null> {
    const records = await this.repo().findMany(undefined, {orderBy: "sequence", order: "desc", limit: 1})
    return records[0] ?? null
  }

  async list(filter: {tenantId?: string | null; action?: string; limit?: number} = {}): Promise<AuditRecord[]> {
    const where: Partial<AuditRecord> = {}
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    if (filter.action) where.action = filter.action
    return this.repo().findMany(where, {orderBy: "sequence", order: "asc", limit: filter.limit ?? 1_000})
  }

  async verify(): Promise<AuditVerification> {
    const records = await this.repo().findMany(undefined, {orderBy: "sequence", order: "asc"})
    let previousHash = AUDIT_GENESIS
    let expectedSequence = 1
    for (const record of records) {
      if (record.sequence !== expectedSequence) {
        return {
          valid: false,
          records: records.length,
          head: records.at(-1)?.hash ?? AUDIT_GENESIS,
          brokenAt: record.sequence,
          reason: "sequence",
        }
      }
      if (record.previousHash !== previousHash) {
        return {
          valid: false,
          records: records.length,
          head: records.at(-1)?.hash ?? AUDIT_GENESIS,
          brokenAt: record.sequence,
          reason: "previous-hash",
        }
      }
      const expectedHash = hashValue({
        sequence: record.sequence,
        action: record.action,
        payloadHash: record.payloadHash,
        previousHash: record.previousHash,
      })
      if (record.hash !== expectedHash) {
        return {
          valid: false,
          records: records.length,
          head: records.at(-1)?.hash ?? AUDIT_GENESIS,
          brokenAt: record.sequence,
          reason: "hash",
        }
      }
      previousHash = record.hash
      expectedSequence += 1
    }
    return {
      valid: true,
      records: records.length,
      head: previousHash,
      brokenAt: null,
      reason: null,
    }
  }

  async assertChain(): Promise<AuditVerification> {
    const verification = await this.verify()
    if (!verification.valid) {
      throw new AgentError(AGENT_ERRORS.AUDIT_CHAIN_BROKEN, {
        brokenAt: verification.brokenAt,
        reason: verification.reason,
      })
    }
    return verification
  }

  async export(): Promise<AuditExport> {
    const records = await this.list({limit: 100_000})
    const verification = await this.verify()
    return {
      module: "@raiton/agents",
      generatedAt: this.iso(),
      algorithm: "sha256",
      chain: "linear-previous-hash",
      records,
      head: verification.head,
      count: records.length,
    }
  }

  verifyExport(payload: AuditExport): AuditVerification {
    let previousHash = AUDIT_GENESIS
    let expectedSequence = 1
    for (const record of payload.records) {
      if (record.sequence !== expectedSequence || record.previousHash !== previousHash) {
        return {valid: false, records: payload.records.length, head: payload.head, brokenAt: record.sequence, reason: "chain"}
      }
      const expectedHash = hashValue({
        sequence: record.sequence,
        action: record.action,
        payloadHash: record.payloadHash,
        previousHash: record.previousHash,
      })
      if (record.hash !== expectedHash) {
        return {valid: false, records: payload.records.length, head: payload.head, brokenAt: record.sequence, reason: "hash"}
      }
      previousHash = record.hash
      expectedSequence += 1
    }
    const valid = previousHash === payload.head && payload.count === payload.records.length
    return {valid, records: payload.records.length, head: previousHash, brokenAt: null, reason: valid ? null : "head"}
  }
}
