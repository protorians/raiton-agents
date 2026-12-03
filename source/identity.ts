import type {
  AgentBudget,
  AgentContext,
  AgentDefinition,
  AgentIdentity,
  AgentsAdapter,
  AgentsConfig,
  IdentityStatus,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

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
  target: string
  reason: string
  activatedAt: string
}

/** Tenant/agent kill switch and sandbox limits. */
export class SandboxService {
  private readonly killed = new Map<string, KillSwitchRecord>()

  constructor(private readonly config: AgentsConfig) {}

  kill(target: string, reason: string): KillSwitchRecord {
    const record: KillSwitchRecord = {target, reason, activatedAt: new Date().toISOString()}
    this.killed.set(target, record)
    return record
  }

  revive(target: string): boolean {
    return this.killed.delete(target)
  }

  isKilled(targets: Array<string | null | undefined>): KillSwitchRecord | null {
    for (const target of targets) {
      if (!target) continue
      const record = this.killed.get(target) ?? this.killed.get("*")
      if (record) return record
    }
    return null
  }

  assertOperational(targets: Array<string | null | undefined>): void {
    const record = this.isKilled(targets)
    if (record) {
      throw new AgentError(AGENT_ERRORS.SANDBOX_LIMIT, {
        target: record.target,
        reason: record.reason,
        activatedAt: record.activatedAt,
      })
    }
  }

  get maxConcurrency(): number {
    return this.config.sandbox.maxConcurrency
  }
}
