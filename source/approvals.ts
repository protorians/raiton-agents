import type {
  AgentsAdapter,
  AgentsConfig,
  ApprovalDecision,
  ApprovalRequest,
  JsonObject,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export interface ApprovalInput {
  runId: string
  agentId: string
  stepId?: string | null
  toolName: string
  args: JsonObject
  requestedBy?: string | null
  tenantId?: string | null
  ttlSeconds?: number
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
    return this.adapter.approvals.create({
      runId: input.runId,
      agentId: input.agentId,
      stepId: input.stepId ?? null,
      toolName: input.toolName,
      args: input.args,
      status: "pending",
      requestedBy: input.requestedBy ?? null,
      requestedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttl * 1_000).toISOString(),
      decidedBy: null,
      decidedAt: null,
      reason: null,
      tenantId: input.tenantId ?? null,
    } as any)
  }

  async get(id: string): Promise<ApprovalRequest> {
    const approval = await this.adapter.approvals.findById(id)
    if (!approval) throw new AgentError(AGENT_ERRORS.APPROVAL_NOT_FOUND, {approvalId: id})
    return approval
  }

  async pendingForRun(runId: string): Promise<ApprovalRequest[]> {
    return this.adapter.approvals.findMany({runId, status: "pending"}, {orderBy: "createdAt", order: "asc"})
  }

  async listPending(filter: {tenantId?: string | null; agentId?: string} = {}): Promise<ApprovalRequest[]> {
    const where: Partial<ApprovalRequest> = {status: "pending"}
    if (filter.tenantId !== undefined) where.tenantId = filter.tenantId
    if (filter.agentId) where.agentId = filter.agentId
    return this.adapter.approvals.findMany(where, {orderBy: "createdAt", order: "asc"})
  }

  async decide(id: string, input: ApprovalDecision): Promise<ApprovalRequest> {
    const approval = await this.get(id)
    if (input.tenantId !== undefined && (approval.tenantId ?? null) !== (input.tenantId ?? null)) {
      throw new AgentError(AGENT_ERRORS.APPROVAL_NOT_FOUND, {approvalId: id})
    }
    if (approval.status !== "pending") {
      throw new AgentError(AGENT_ERRORS.APPROVAL_ALREADY_DECIDED, {approvalId: id, status: approval.status})
    }
    if (approval.expiresAt <= new Date().toISOString()) {
      await this.adapter.approvals.update(id, {status: "expired"})
      throw new AgentError(AGENT_ERRORS.APPROVAL_EXPIRED, {approvalId: id, expiresAt: approval.expiresAt})
    }
    const updated = await this.adapter.approvals.update(id, {
      status: input.decision,
      decidedBy: input.decidedBy ?? null,
      decidedAt: new Date().toISOString(),
      reason: input.reason ?? null,
    })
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
