import type {
  AgentBudget,
  AgentContext,
  AgentDefinition,
  AgentIdentity,
  AgentsAdapter,
  AgentsConfig,
  DurableKillSwitchRecord,
  IdentityStatus,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import type {AuditService} from "./audit.ts"
import {hashValue} from "./utils/redact.ts"

export interface IdentityInput {
  agentId: string
  principalId: string
  ownerId?: string
  tenantId?: string | null
  scopes?: string[]
  budget?: AgentBudget
  expiresAt?: string | null
}

export class IdentityService {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  async register(input: IdentityInput): Promise<AgentIdentity> {
    if (!this.config.capabilities.includes("identity")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "identity"})
    }
    const existing = await this.adapter.identities.findOne({
      agentId: input.agentId,
      principalId: input.principalId,
      tenantId: input.tenantId ?? null,
    } as Partial<AgentIdentity>)
    const data = {
      agentId: input.agentId,
      principalId: input.principalId,
      ownerId: input.ownerId ?? input.principalId,
      tenantId: input.tenantId ?? null,
      scopes: input.scopes ?? [],
      budget: input.budget ?? this.config.budget,
      status: "active" as IdentityStatus,
      expiresAt: input.expiresAt ?? null,
    }
    if (existing) {
      return (await this.adapter.identities.update(existing.id, data as Partial<AgentIdentity>)) ?? existing
    }
    return this.adapter.identities.create(data as any)
  }

  async find(agentId: string, principalId?: string | null, tenantId?: string | null): Promise<AgentIdentity | null> {
    if (!principalId) return null
    return this.adapter.identities.findOne({
      agentId,
      principalId,
      tenantId: tenantId ?? null,
    } as Partial<AgentIdentity>)
  }

  async status(agentId: string, principalId?: string | null, tenantId?: string | null): Promise<IdentityStatus | "missing"> {
    const identity = await this.find(agentId, principalId, tenantId)
    if (!identity) return "missing"
    if (identity.expiresAt && identity.expiresAt <= new Date().toISOString()) return "revoked"
    return identity.status
  }

  async assertCanRun(agent: AgentDefinition, context: AgentContext): Promise<AgentIdentity | null> {
    const identity = await this.find(agent.id, context.principalId, context.tenantId)
    if (!identity) {
      if (this.config.mode === "multi" && context.principalId) {
        throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {
          agent: agent.name,
          principalId: context.principalId,
        })
      }
      return null
    }
    const status = identity.expiresAt && identity.expiresAt <= new Date().toISOString() ? "revoked" : identity.status
    if (status !== "active") {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REVOKED, {agent: agent.name, status})
    }
    return identity
  }

  async setStatus(agentId: string, principalId: string, status: IdentityStatus, tenantId?: string | null): Promise<AgentIdentity> {
    const identity = await this.find(agentId, principalId, tenantId)
    if (!identity) throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {agentId, principalId})
    const updated = await this.adapter.identities.update(identity.id, {status})
    return updated ?? identity
  }

  async addScopes(agentId: string, principalId: string, scopes: string[], tenantId?: string | null): Promise<AgentIdentity> {
    const identity = await this.find(agentId, principalId, tenantId)
    if (!identity) throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {agentId, principalId})
    const next = Array.from(new Set([...identity.scopes, ...scopes]))
    const updated = await this.adapter.identities.update(identity.id, {scopes: next})
    return updated ?? identity
  }
}

export interface KillSwitchRecord {
  id?: string
  target: string
  reason: string
  activatedAt: string
  scope?: DurableKillSwitchRecord["scope"]
  tenantId?: string | null
  activatedBy?: string | null
  releasedAt?: string | null
  proofHash?: string
}

export interface SandboxOptions {
  adapter?: AgentsAdapter
  audit?: AuditService
  now?: () => number
  onKillSwitch?: (record: KillSwitchRecord, action: "activated" | "released") => void
}

function scopeOf(target: string, explicit?: DurableKillSwitchRecord["scope"]): DurableKillSwitchRecord["scope"] {
  if (explicit) return explicit
  if (target === "*") return "organization"
  if (target.startsWith("tenant:")) return "tenant"
  if (target.startsWith("actor:")) return "actor"
  return "agent"
}

/** Tenant/agent durable kill switch and sandbox limits. */
export class SandboxService {
  private readonly killed = new Map<string, KillSwitchRecord>()
  private readonly adapter?: AgentsAdapter
  private readonly audit?: AuditService
  private readonly now: () => number
  private readonly onKillSwitch?: SandboxOptions["onKillSwitch"]
  private synced = false
  private lastSync = 0
  private readonly pendingTargets = new Set<string>()

  constructor(private readonly config: AgentsConfig, options: SandboxOptions = {}) {
    this.adapter = options.adapter
    this.audit = options.audit
    this.now = options.now ?? (() => Date.now())
    this.onKillSwitch = options.onKillSwitch
  }

  private iso(): string {
    return new Date(this.now()).toISOString()
  }

  kill(target: string, reason: string, metadata: Partial<KillSwitchRecord> = {}): KillSwitchRecord {
    const activatedAt = metadata.activatedAt ?? this.iso()
    const record: KillSwitchRecord = {
      id: metadata.id ?? crypto.randomUUID(),
      target,
      reason,
      activatedAt,
      scope: scopeOf(target, metadata.scope),
      tenantId: metadata.tenantId ?? null,
      activatedBy: metadata.activatedBy ?? null,
      releasedAt: null,
      proofHash: hashValue({target, reason, activatedAt}),
    }
    this.killed.set(target, record)
    this.pendingTargets.add(target)
    this.onKillSwitch?.(record, "activated")
    void this.audit?.safeAppend({
      action: "kill-switch.activated",
      subjectType: "kill-switch",
      subjectId: target,
      outcome: "success",
      tenantId: record.tenantId ?? null,
      actorId: record.activatedBy ?? null,
      metadata: {reason, scope: record.scope ?? "agent", proofHash: record.proofHash ?? hashValue(record)},
    })
    void this.persist(record)
    return record
  }

  revive(target: string, metadata: {actorId?: string | null} = {}): boolean {
    const existed = this.killed.delete(target)
    this.pendingTargets.delete(target)
    this.onKillSwitch?.({target, reason: "released", activatedAt: this.iso(), releasedAt: this.iso()}, "released")
    void this.audit?.safeAppend({
      action: "kill-switch.released",
      subjectType: "kill-switch",
      subjectId: target,
      outcome: "success",
      actorId: metadata.actorId ?? null,
      metadata: {},
    })
    void this.releasePersisted(target, metadata.actorId ?? null)
    return existed
  }

  private async persist(record: KillSwitchRecord): Promise<void> {
    const repo = this.adapter?.killSwitches
    if (!repo) return
    try {
      const active = await repo.findMany({target: record.target} as Partial<DurableKillSwitchRecord>)
      for (const previous of active) {
        if (!previous.releasedAt) await repo.update(previous.id, {releasedAt: record.activatedAt, releasedBy: record.activatedBy ?? null})
      }
      await repo.create({
        target: record.target,
        scope: record.scope ?? "agent",
        reason: record.reason,
        activatedAt: record.activatedAt,
        activatedBy: record.activatedBy ?? null,
        releasedAt: null,
        releasedBy: null,
        proofHash: record.proofHash ?? hashValue(record),
        tenantId: record.tenantId ?? null,
      } as any)
    } catch {
      // Durable storage is best-effort here; the local switch still stops work.
    } finally {
      this.pendingTargets.delete(record.target)
    }
  }

  private async releasePersisted(target: string, actorId: string | null): Promise<void> {
    const repo = this.adapter?.killSwitches
    if (!repo) return
    try {
      const active = await repo.findMany({target} as Partial<DurableKillSwitchRecord>)
      for (const record of active) {
        if (!record.releasedAt) await repo.update(record.id, {releasedAt: this.iso(), releasedBy: actorId})
      }
    } catch {
      // See persist().
    }
  }

  /** Reload durable switches so a restart or another instance is honoured. */
  async sync(): Promise<void> {
    const repo = this.adapter?.killSwitches
    if (!repo) {
      this.synced = true
      this.lastSync = this.now()
      return
    }
    try {
      const records = await repo.findMany()
      const pending = new Map([...this.killed].filter(([target]) => this.pendingTargets.has(target)))
      this.killed.clear()
      for (const record of records) {
        if (record.releasedAt) continue
        this.killed.set(record.target, {
          id: record.id,
          target: record.target,
          reason: record.reason,
          activatedAt: record.activatedAt,
          scope: record.scope,
          tenantId: record.tenantId ?? null,
          activatedBy: record.activatedBy ?? null,
          releasedAt: null,
          proofHash: record.proofHash,
        })
      }
      for (const [target, record] of pending) this.killed.set(target, record)
      this.synced = true
      this.lastSync = this.now()
    } catch {
      this.synced = true
      this.lastSync = this.now()
    }
  }

  private async refresh(): Promise<void> {
    // Always re-read: kill-switch propagation must not wait for a restart or a
    // long cache window.
    await this.sync()
  }

  isKilled(targets: Array<string | null | undefined>): KillSwitchRecord | null {
    for (const target of targets) {
      if (!target) continue
      const record = this.killed.get(target) ?? this.killed.get("*") ?? this.killed.get(`tenant:${target}`)
        ?? this.killed.get(`actor:${target}`)
      if (record) return record
    }
    return null
  }

  assertOperational(targets: Array<string | null | undefined>): Promise<void> {
    const immediate = this.isKilled(targets)
    if (immediate) throw this.denied(immediate)
    return this.refresh().then(() => {
      const record = this.isKilled(targets)
      if (record) throw this.denied(record)
    })
  }

  private denied(record: KillSwitchRecord): AgentError {
    return new AgentError(AGENT_ERRORS.SANDBOX_LIMIT, {
      target: record.target,
      reason: record.reason,
      activatedAt: record.activatedAt,
      dimension: "kill-switch",
    })
  }

  async listActive(): Promise<KillSwitchRecord[]> {
    await this.refresh()
    return [...this.killed.values()]
  }

  get maxConcurrency(): number {
    return this.config.sandbox.maxConcurrency
  }
}
