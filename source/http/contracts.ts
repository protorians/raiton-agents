import {t} from "raiton/contracts"

export const RunBody = t.object({
  agent: t.string(),
  goal: t.string(),
  input: t.optional(t.any()),
  budget: t.optional(t.any()),
  delegationToken: t.optional(t.string()),
  traceparent: t.optional(t.string()),
})

export const ApproveBody = t.object({
  decision: t.string(),
  reason: t.optional(t.string()),
  decidedBy: t.optional(t.string()),
})

export const CancelBody = t.object({reason: t.optional(t.string())})

export const EvalBody = t.object({
  agent: t.string(),
  scenarios: t.any(),
  gate: t.optional(t.boolean()),
  baselineId: t.optional(t.string()),
  requireBaseline: t.optional(t.boolean()),
  publishBaseline: t.optional(t.boolean()),
})

export const ReplayBody = t.object({runId: t.string(), mode: t.optional(t.string())})

export const HandoffBody = t.object({
  parentRunId: t.string(),
  target: t.string(),
  goal: t.optional(t.string()),
  input: t.optional(t.any()),
  budget: t.optional(t.any()),
  budgetMode: t.optional(t.string()),
  failureOwner: t.optional(t.string()),
})

export const DelegateBody = t.object({
  subjectId: t.string(),
  actorId: t.optional(t.string()),
  agentId: t.optional(t.string()),
  audience: t.optional(t.string()),
  scopes: t.array(t.string()),
  subjectScopes: t.optional(t.array(t.string())),
  ttlSeconds: t.optional(t.number()),
  parentJti: t.optional(t.string()),
})

export const RevokeDelegationBody = t.object({jti: t.string()})

export const McpTrustBody = t.object({
  name: t.string(),
  description: t.optional(t.string()),
  transport: t.string(),
  endpoint: t.optional(t.string()),
  allowedTools: t.array(t.string()),
  sensitiveTools: t.optional(t.array(t.string())),
  scopes: t.optional(t.array(t.string())),
  quotaPerMinute: t.optional(t.number()),
  timeoutMs: t.optional(t.number()),
  schemaPolicy: t.optional(t.string()),
})

export const McpDiscoverBody = t.object({
  name: t.string(),
  registerTools: t.optional(t.boolean()),
})

export const McpCallBody = t.object({name: t.string(), args: t.optional(t.any())})

export const KillBody = t.object({target: t.string(), reason: t.string()})
export const ReviveBody = t.object({target: t.string()})
export const DsrBody = t.object({principalId: t.string(), kind: t.optional(t.string())})
export const ReadinessBody = t.object({evidence: t.optional(t.any())})

export const View = t.any()
