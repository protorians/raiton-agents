import type {
  AgentsAdapter,
  AgentsConfig,
  ApprovalDecision,
  ApprovalDecisionEntry,
  ApprovalRequest,
  JsonObject,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {hashValue} from "./utils/redact.ts"
import {truncateText} from "./bounds.ts"

export interface ApprovalInput {
  runId: string
  agentId: string
  agentVersion?: number | null
  stepId?: string | null
  toolName: string
  toolVersion?: string | null
  toolHash?: string | null
  schemaHash?: string | null
  args: JsonObject
  requestedBy?: string | null
  tenantId?: string | null
  ttlSeconds?: number
  quorum?: number
}

export class ApprovalService {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
  ) {}

  async request(input: ApprovalInput): Promise<ApprovalRequest> {
    if (!this.config.capabilities.includes("human-in-the-loop")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "human-in-the-loop"})
    }
    const now = Date.now()
    const ttl = Math.max(1, input.ttlSeconds ?? this.config.approval.ttlSeconds)
    const quorum = Math.max(1, input.quorum ?? this.config.approval.quorum)
    return this.adapter.approvals.create({
      runId: input.runId,
      agentId: input.agentId,
      agentVersion: input.agentVersion ?? null,
      stepId: input.stepId ?? null,
      toolName: input.toolName,
      toolVersion: input.toolVersion ?? null,
      toolHash: input.toolHash ?? null,
      schemaHash: input.schemaHash ?? null,
      argsHash: hashValue(input.args),
      args: input.args,
      status: "pending",
      requestedBy: input.requestedBy ?? null,
      requestedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttl * 1_000).toISOString(),
      decidedBy: null,
      decidedAt: null,
      reason: null,
      tenantId: input.tenantId ?? null,
      quorum,
      decisions: [],
    } as any)
  }

  async get(id: string, context: {tenantId?: string | null} = {}): Promise<ApprovalRequest> {
    if (this.config.mode === "multi" && context.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "approval"})
    }
    const approval = await this.adapter.approvals.findById(id)
    if (!approval) throw new AgentError(AGENT_ERRORS.APPROVAL_NOT_FOUND, {approvalId: id})
    if (context.tenantId !== undefined && (approval.tenantId ?? null) !== (context.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.APPROVAL_NOT_FOUND, {approvalId: id})
    }
    return approval
  }

  async pendingForRun(runId: string, tenantId?: string | null): Promise<ApprovalRequest[]> {
    const where: Partial<ApprovalRequest> = {runId, status: "pending"}
    if (tenantId !== undefined) where.tenantId = tenantId
    return this.adapter.approvals.findMany(where, {orderBy: "createdAt", order: "asc"})
  }

  async listPending(filter: {tenantId?: string | null; agentId?: string} = {}): Promise<ApprovalRequest[]> {
    if (this.config.mode === "multi" && filter.tenantId === undefined) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "tenantId", operation: "approval.list"})
    }
    const where: Partial<ApprovalRequest> = {status: "pending"}
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    if (filter.agentId) where.agentId = filter.agentId
    return this.adapter.approvals.findMany(where, {orderBy: "createdAt", order: "asc"})
  }

  async decide(id: string, input: ApprovalDecision): Promise<ApprovalRequest> {
    if (this.config.mode === "multi" && !input.decidedBy) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "decidedBy", operation: "approval.decide"})
    }
    const approval = await this.get(id, {tenantId: input.tenantId})
    if (approval.status !== "pending") {
      // Idempotent replay of the same decision; an opposite decision is a conflict.
      if (approval.status === input.decision) return approval
      if (approval.status === "expired") {
        throw new AgentError(AGENT_ERRORS.APPROVAL_EXPIRED, {approvalId: id, expiresAt: approval.expiresAt})
      }
      throw new AgentError(AGENT_ERRORS.APPROVAL_ALREADY_DECIDED, {approvalId: id, status: approval.status})
    }
    if (approval.expiresAt <= new Date().toISOString()) {
      await this.adapter.approvals.update(id, {status: "expired"})
      throw new AgentError(AGENT_ERRORS.APPROVAL_EXPIRED, {approvalId: id, expiresAt: approval.expiresAt})
    }
    if (
      !this.config.approval.allowSelfApproval
      && input.decidedBy
      && approval.requestedBy
      && input.decidedBy === approval.requestedBy
    ) {
      throw new AgentError(AGENT_ERRORS.SELF_APPROVAL_DENIED, {approvalId: id})
    }
    if (
      approval.argsHash
      && approval.argsHash !== hashValue(approval.args)
    ) {
      throw new AgentError(AGENT_ERRORS.APPROVAL_BINDING_MISMATCH, {approvalId: id, field: "argsHash"})
    }
    const reason = input.reason === undefined || input.reason === null
      ? null
      : truncateText(input.reason, "approvalReason", this.config.limits).text
    const quorum = Math.max(1, approval.quorum ?? this.config.approval.quorum)
    const decisions: ApprovalDecisionEntry[] = [...(approval.decisions ?? [])]
    const decidedBy = input.decidedBy
    if (!decidedBy && quorum > 1) {
      throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {field: "decidedBy", operation: "approval.decide"})
    }
    if (decidedBy) {
      const previous = decisions.find(entry => entry.decidedBy === decidedBy)
      if (previous) {
        if (previous.decision === input.decision) return approval
        throw new AgentError(AGENT_ERRORS.APPROVAL_ALREADY_DECIDED, {
          approvalId: id,
          status: previous.decision,
        })
      }
      decisions.push({
        decidedBy,
        decision: input.decision,
        decidedAt: new Date().toISOString(),
        reason,
      })
    }
    const approvals = decisions.filter(entry => entry.decision === "approved").length
    const denied = decisions.some(entry => entry.decision === "denied")
    const status: ApprovalRequest["status"] = !decidedBy && quorum === 1
      ? input.decision
      : denied
        ? "denied"
        : approvals >= quorum
          ? "approved"
          : "pending"
    const updated = await this.adapter.approvals.update(id, {
      status,
      decidedBy: decidedBy ?? approval.decidedBy ?? null,
      decidedAt: status === "pending" ? null : new Date().toISOString(),
      reason: status === "pending" ? approval.reason ?? null : reason,
      quorum,
      decisions,
    } as Partial<ApprovalRequest>)
    if (!updated) throw new AgentError(AGENT_ERRORS.APPROVAL_NOT_FOUND, {approvalId: id})
    return updated
  }

  async expirePending(now = new Date()): Promise<number> {
    const pending = await this.adapter.approvals.findMany({status: "pending"})
    let expired = 0
    for (const approval of pending) {
      if (approval.expiresAt <= now.toISOString()) {
        await this.adapter.approvals.update(approval.id, {status: "expired"})
        expired += 1
      }
    }
    return expired
  }
}
