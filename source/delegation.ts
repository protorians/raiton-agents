import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto"
import type {
  AgentsAdapter,
  AgentsConfig,
  DelegationStatus,
  DelegationTokenRecord,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export interface DelegationRequest {
  subjectId: string
  actorId?: string | null
  agentId?: string | null
  audience?: string
  scopes: string[]
  subjectScopes?: string[]
  ttlSeconds?: number
  tenantId?: string | null
  parentJti?: string | null
}

export interface DelegationClaims {
  jti: string
  iss: string
  sub: string
  act?: string
  aud: string
  scope: string[]
  iat: number
  exp: number
  tenantId?: string | null
  agentId?: string | null
  parentJti?: string | null
}

export interface DelegationVerification {
  claims: DelegationClaims
  record: DelegationTokenRecord
}

export interface DelegationServiceOptions {
  signingKey?: string | Uint8Array
  now?: () => number
}

const PREFIX = "rag1"

function base64url(value: Buffer | string): string {
  const buffer = typeof value === "string" ? Buffer.from(value, "utf8") : value
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function decodeBase64url(value: string): Buffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/")
  return Buffer.from(normalized, "base64")
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

function sameScopes(granted: string[], required: string[]): string[] {
  return required.filter(scope => !granted.includes(scope))
}

/**
 * On-behalf-of delegation profile inspired by RFC 8693: explicit audience,
 * reduced scopes, bounded expiration and replay protection. Only a hash of the
 * token is persisted; the secret never reaches the adapter, logs or traces.
 */
export class DelegationService {
  private readonly key: Buffer
  private readonly now: () => number

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
    options: DelegationServiceOptions = {},
  ) {
    const provided = options.signingKey
    this.key = provided === undefined
      ? randomBytes(32)
      : typeof provided === "string"
        ? Buffer.from(provided, "utf8")
        : Buffer.from(provided)
    if (this.key.length < 16) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {
        field: "delegation.signingKey",
        reason: "La clé de signature doit contenir au moins 16 octets.",
      })
    }
    this.now = options.now ?? (() => Date.now())
  }

  private assertEnabled(): void {
    if (!this.config.capabilities.includes("delegation") || !this.config.delegation.enabled) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "delegation"})
    }
  }

  private sign(payload: string): string {
    return createHmac("sha256", this.key).update(`${PREFIX}.${payload}`).digest("hex")
  }

  private encode(claims: DelegationClaims): string {
    const payload = base64url(JSON.stringify(claims))
    return `${PREFIX}.${payload}.${this.sign(payload)}`
  }

  private decode(token: string): DelegationClaims {
    const parts = token.split(".")
    if (parts.length !== 3 || parts[0] !== PREFIX) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "format"})
    }
    const expected = this.sign(parts[1])
    const actual = parts[2]
    if (expected.length !== actual.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "signature"})
    }
    try {
      const claims = JSON.parse(decodeBase64url(parts[1]).toString("utf8")) as DelegationClaims
      if (!claims.jti || !claims.sub || !claims.aud || !Array.isArray(claims.scope) || !claims.iat || !claims.exp) {
        throw new Error("claims")
      }
      return claims
    } catch {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "claims"})
    }
  }

  async issue(input: DelegationRequest): Promise<{token: string; claims: DelegationClaims; record: DelegationTokenRecord}> {
    this.assertEnabled()
    if (!input.subjectId) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "subjectId"})
    }
    const requested = Array.from(new Set(input.scopes ?? []))
    if (input.subjectScopes) {
      const missing = sameScopes(input.subjectScopes, requested)
      if (missing.length > 0) {
        throw new AgentError(AGENT_ERRORS.SCOPE_ESCALATION_BLOCKED, {missingScopes: missing})
      }
    }
    const audience = input.audience ?? this.config.delegation.audience
    if (!audience) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_AUDIENCE_MISMATCH, {audience})
    }
    const ttl = Math.max(1, Math.min(input.ttlSeconds ?? this.config.delegation.ttlSeconds, 86_400))
    const issued = this.now()
    const claims: DelegationClaims = {
      jti: crypto.randomUUID(),
      iss: this.config.delegation.issuer,
      sub: input.subjectId,
      ...(input.actorId ? {act: input.actorId} : {}),
      aud: audience,
      scope: requested,
      iat: Math.floor(issued / 1_000),
      exp: Math.floor((issued + ttl * 1_000) / 1_000),
      ...(input.tenantId ? {tenantId: input.tenantId} : {}),
      ...(input.agentId ? {agentId: input.agentId} : {}),
      ...(input.parentJti ? {parentJti: input.parentJti} : {}),
    }
    const token = this.encode(claims)
    const record = await this.adapter.delegations.create({
      jti: claims.jti,
      tokenHash: tokenHash(token),
      issuer: claims.iss,
      subjectId: claims.sub,
      actorId: claims.act ?? null,
      agentId: claims.agentId ?? null,
      audience: claims.aud,
      scopes: claims.scope,
      issuedAt: new Date(claims.iat * 1_000).toISOString(),
      expiresAt: new Date(claims.exp * 1_000).toISOString(),
      consumedAt: null,
      revokedAt: null,
      status: "issued" as DelegationStatus,
      parentJti: claims.parentJti ?? null,
      tenantId: input.tenantId ?? null,
    } as any)
    return {token, claims, record}
  }

  private async recordFor(claims: DelegationClaims): Promise<DelegationTokenRecord> {
    const record = await this.adapter.delegations.findOne({jti: claims.jti})
    if (!record) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "unknown", jti: claims.jti})
    }
    return record
  }

  async verify(
    token: string,
    options: {audience?: string; requiredScopes?: string[]; tenantId?: string | null; agentId?: string | null} = {},
  ): Promise<DelegationVerification> {
    this.assertEnabled()
    const claims = this.decode(token)
    if (claims.iss !== this.config.delegation.issuer) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "issuer"})
    }
    const audience = options.audience ?? this.config.delegation.audience
    if (audience && claims.aud !== audience) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_AUDIENCE_MISMATCH, {audience, tokenAudience: claims.aud})
    }
    if (claims.exp * 1_000 <= this.now()) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_EXPIRED, {expiresAt: new Date(claims.exp * 1_000).toISOString()})
    }
    if (options.tenantId !== undefined && (claims.tenantId ?? null) !== (options.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "tenant"})
    }
    if (options.agentId && claims.agentId && claims.agentId !== options.agentId) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "agent"})
    }
    if (options.requiredScopes) {
      const missing = sameScopes(claims.scope, options.requiredScopes)
      if (missing.length > 0) {
        throw new AgentError(AGENT_ERRORS.SCOPE_ESCALATION_BLOCKED, {missingScopes: missing})
      }
    }
    const record = await this.recordFor(claims)
    if (record.status === "revoked" || record.revokedAt) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "revoked", jti: claims.jti})
    }
    if (record.status === "expired") {
      throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_EXPIRED, {jti: claims.jti})
    }
    if (record.status === "consumed" && this.config.delegation.singleUse) {
      throw new AgentError(AGENT_ERRORS.DELEGATION_REPLAY, {jti: claims.jti})
    }
    return {claims, record}
  }

  async consume(
    token: string,
    options: {audience?: string; requiredScopes?: string[]; tenantId?: string | null; agentId?: string | null} = {},
  ): Promise<DelegationVerification> {
    const verification = await this.verify(token, options)
    if (this.config.delegation.singleUse) {
      const consumedAt = new Date(this.now()).toISOString()
      const updated = await this.adapter.delegations.update(verification.record.id, {
        status: "consumed" as DelegationStatus,
        consumedAt,
      })
      if (updated) verification.record = updated
    }
    return verification
  }

  async introspect(jti: string): Promise<DelegationTokenRecord> {
    const record = await this.adapter.delegations.findOne({jti})
    if (!record) throw new AgentError(AGENT_ERRORS.DELEGATION_TOKEN_INVALID, {reason: "unknown", jti})
    return record
  }

  async revoke(jti: string): Promise<DelegationTokenRecord> {
    const record = await this.introspect(jti)
    const updated = await this.adapter.delegations.update(record.id, {
      status: "revoked" as DelegationStatus,
      revokedAt: new Date(this.now()).toISOString(),
    })
    return updated ?? record
  }

  async list(filter: {subjectId?: string; tenantId?: string | null; limit?: number} = {}): Promise<DelegationTokenRecord[]> {
    const where: Partial<DelegationTokenRecord> = {}
    if (filter.subjectId) where.subjectId = filter.subjectId
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    return this.adapter.delegations.findMany(where, {
      orderBy: "issuedAt",
      order: "desc",
      limit: filter.limit ?? 50,
    })
  }
}
