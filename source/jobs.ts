import type {AgentsAdapter, JobsConfig, JsonObject, OutboxRecord, Repository} from "./types.ts"
import {MemoryRepository} from "./adapters/memory.ts"

export interface OutboxStats {
  pending: number
  dispatched: number
  failed: number
  deadLetters: number
}

export type OutboxHandler = (record: OutboxRecord) => Promise<void> | void

/**
 * Durable, idempotent outbox for asynchronous effects. Jobs use the same
 * table: deduplication key, bounded retries, backoff and a dead-letter queue.
 */
export class OutboxService {
  private readonly fallback = new MemoryRepository<OutboxRecord>()

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: JobsConfig,
    private readonly options: {now?: () => number} = {},
  ) {}

  private repo(): Repository<OutboxRecord> {
    return this.adapter.outbox ?? this.fallback
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private iso(ms = this.now()): string {
    return new Date(ms).toISOString()
  }

  async enqueue(
    topic: string,
    payload: JsonObject,
    options: {deduplicationKey?: string | null; tenantId?: string | null; correlationId?: string | null; availableAt?: string} = {},
  ): Promise<OutboxRecord> {
    if (this.config.enabled && this.config.deduplication && options.deduplicationKey) {
      const existing = await this.repo().findOne({deduplicationKey: options.deduplicationKey} as Partial<OutboxRecord>)
      if (existing && existing.status !== "dead_letter") return existing
    }
    return this.repo().create({
      topic,
      deduplicationKey: options.deduplicationKey ?? null,
      payload,
      status: "pending",
      attempts: 0,
      maxAttempts: this.config.maxAttempts,
      availableAt: options.availableAt ?? this.iso(),
      lastError: null,
      dispatchedAt: null,
      tenantId: options.tenantId ?? null,
      correlationId: options.correlationId ?? null,
    } as any)
  }

  async dispatch(handler: OutboxHandler, limit = 100): Promise<{processed: number; failed: number; deadLettered: number}> {
    if (!this.config.enabled) return {processed: 0, failed: 0, deadLettered: 0}
    const pending = await this.repo().findMany(
      {status: "pending"} as Partial<OutboxRecord>,
      {orderBy: "createdAt", order: "asc", limit},
    )
    const failedRecords = await this.repo().findMany(
      {status: "failed"} as Partial<OutboxRecord>,
      {orderBy: "createdAt", order: "asc", limit},
    )
    const records = [...pending, ...failedRecords]
      .filter((record, index, all) => all.findIndex(item => item.id === record.id) === index)
      .filter(record => Date.parse(record.availableAt) <= this.now())
      .slice(0, limit)
    let processed = 0
    let failed = 0
    let deadLettered = 0
    for (const record of pending) {
      if (Date.parse(record.availableAt) > this.now()) continue
      try {
        await handler(record)
        await this.repo().update(record.id, {status: "dispatched", dispatchedAt: this.iso(), lastError: null})
        processed += 1
      } catch (error: any) {
        failed += 1
        const attempts = record.attempts + 1
        const dead = attempts >= record.maxAttempts
        if (dead && this.config.deadLetter) deadLettered += 1
        await this.repo().update(record.id, {
          status: dead ? "dead_letter" : "failed",
          attempts,
          lastError: String(error?.message ?? error).slice(0, 500),
          availableAt: this.iso(this.now() + this.config.retryDelayMs * Math.max(1, attempts)),
        })
      }
    }
    return {processed, failed, deadLettered}
  }

  async markDispatched(id: string): Promise<void> {
    await this.repo().update(id, {status: "dispatched", dispatchedAt: this.iso(), lastError: null})
  }

  async markFailed(id: string, error: unknown): Promise<void> {
    await this.repo().update(id, {status: "failed", lastError: String((error as any)?.message ?? error).slice(0, 500)})
  }

  /** Requeue failed records once their backoff expires. */
  async retryFailed(): Promise<number> {
    const failed = await this.repo().findMany({status: "failed"} as Partial<OutboxRecord>)
    let retried = 0
    for (const record of failed) {
      if (Date.parse(record.availableAt) > this.now()) continue
      await this.repo().update(record.id, {status: "pending"})
      retried += 1
    }
    return retried
  }

  async deadLetters(): Promise<OutboxRecord[]> {
    return this.repo().findMany({status: "dead_letter"} as Partial<OutboxRecord>, {orderBy: "createdAt", order: "asc"})
  }

  async replayDeadLetter(id: string): Promise<OutboxRecord | null> {
    const record = await this.repo().findById(id)
    if (!record || record.status !== "dead_letter") return null
    return this.repo().update(id, {status: "pending", attempts: 0, availableAt: this.iso(), lastError: null})
  }

  async stats(): Promise<OutboxStats> {
    const all = await this.repo().findMany()
    return {
      pending: all.filter(record => record.status === "pending").length,
      dispatched: all.filter(record => record.status === "dispatched").length,
      failed: all.filter(record => record.status === "failed").length,
      deadLetters: all.filter(record => record.status === "dead_letter").length,
    }
  }

  async cleanupDispatched(olderThanMs = 86_400_000): Promise<number> {
    const cutoff = this.now() - olderThanMs
    let removed = 0
    for (const record of await this.repo().findMany({status: "dispatched"} as Partial<OutboxRecord>)) {
      if (!record.dispatchedAt) continue
      if (Date.parse(record.dispatchedAt) < cutoff) {
        await this.repo().delete(record.id)
        removed += 1
      }
    }
    return removed
  }
}
