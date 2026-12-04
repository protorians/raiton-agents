import {defineCommand, defineQuery, t} from "raiton/contracts"

const ctx = {
  tenantId: t.optional(t.string()),
  principalId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
  idempotencyKey: t.optional(t.string()),
  scopes: t.optional(t.array(t.string())),
}

const {principalId: _ctxPrincipalId, ...ctxWithoutPrincipal} = ctx

export const RunAgentCommand = defineCommand({
  name: "agent.run",
  version: 1,
  payload: t.object({
    agent: t.string(),
    goal: t.string(),
    input: t.optional(t.any()),
    budget: t.optional(t.any()),
    delegationToken: t.optional(t.string()),
    traceparent: t.optional(t.string()),
    ...ctx,
  }),
})

export const ApproveAgentCommand = defineCommand({
  name: "agent.approve",
  version: 1,
  payload: t.object({
    approvalId: t.string(),
    decision: t.string(),
    reason: t.optional(t.string()),
    decidedBy: t.optional(t.string()),
    ...ctx,
  }),
})

export const CancelAgentCommand = defineCommand({
  name: "agent.cancel",
  version: 1,
  payload: t.object({runId: t.string(), reason: t.optional(t.string()), ...ctx}),
})

export const ReplayAgentCommand = defineCommand({
  name: "agent.replay",
  version: 1,
  payload: t.object({runId: t.string(), mode: t.optional(t.string()), ...ctx}),
})

export const EvalAgentCommand = defineCommand({
  name: "agent.eval",
  version: 1,
  payload: t.object({
    agent: t.string(),
    scenarios: t.any(),
    gate: t.optional(t.boolean()),
    baselineId: t.optional(t.string()),
    requireBaseline: t.optional(t.boolean()),
    publishBaseline: t.optional(t.boolean()),
    ...ctx,
  }),
})

export const InspectRunQuery = defineQuery({
  name: "agent.inspect",
  version: 1,
  payload: t.object({runId: t.string(), ...ctx}),
})

export const TraceRunQuery = defineQuery({
  name: "agent.trace",
  version: 1,
  payload: t.object({runId: t.string(), ...ctx}),
})

export const ListAgentsQuery = defineQuery({
  name: "agent.list",
  version: 1,
  payload: t.object({status: t.optional(t.string()), ...ctx}),
})

export const ListRunsQuery = defineQuery({
  name: "agent.runs",
  version: 1,
  payload: t.object({
    agentId: t.optional(t.string()),
    status: t.optional(t.string()),
    limit: t.optional(t.number()),
    ...ctx,
  }),
})

export const ListApprovalsQuery = defineQuery({
  name: "agent.approvals",
  version: 1,
  payload: t.object({agentId: t.optional(t.string()), ...ctx}),
})

export const HandoffAgentCommand = defineCommand({
  name: "agent.handoff",
  version: 1,
  payload: t.object({
    parentRunId: t.string(),
    target: t.string(),
    goal: t.optional(t.string()),
    input: t.optional(t.any()),
    budget: t.optional(t.any()),
    budgetMode: t.optional(t.string()),
    failureOwner: t.optional(t.string()),
    ...ctx,
  }),
})

export const DelegateAgentCommand = defineCommand({
  name: "agent.delegate",
  version: 1,
  payload: t.object({
    ...ctx,
    subjectId: t.string(),
    delegatedActorId: t.optional(t.string()),
    agentId: t.optional(t.string()),
    audience: t.optional(t.string()),
    requestedScopes: t.array(t.string()),
    subjectScopes: t.optional(t.array(t.string())),
    ttlSeconds: t.optional(t.number()),
    parentJti: t.optional(t.string()),
  }),
})

export const RevokeDelegationCommand = defineCommand({
  name: "agent.delegate.revoke",
  version: 1,
  payload: t.object({jti: t.string(), ...ctx}),
})

export const TrustMcpServerCommand = defineCommand({
  name: "agent.mcp.trust",
  version: 1,
  payload: t.object({
    ...ctx,
    name: t.string(),
    description: t.optional(t.string()),
    transport: t.string(),
    endpoint: t.optional(t.string()),
    allowedTools: t.array(t.string()),
    sensitiveTools: t.optional(t.array(t.string())),
    allowedScopes: t.optional(t.array(t.string())),
    quotaPerMinute: t.optional(t.number()),
    timeoutMs: t.optional(t.number()),
    schemaPolicy: t.optional(t.string()),
  }),
})

export const DiscoverMcpServerCommand = defineCommand({
  name: "agent.mcp.discover",
  version: 1,
  payload: t.object({
    name: t.string(),
    registerTools: t.optional(t.boolean()),
    ...ctx,
  }),
})

export const McpCallCommand = defineCommand({
  name: "agent.mcp.call",
  version: 1,
  payload: t.object({name: t.string(), args: t.optional(t.any()), ...ctx}),
})

export const ListHandoffsQuery = defineQuery({
  name: "agent.handoffs",
  version: 1,
  payload: t.object({parentRunId: t.optional(t.string()), ...ctx}),
})

export const ListDelegationsQuery = defineQuery({
  name: "agent.delegations",
  version: 1,
  payload: t.object({subjectId: t.optional(t.string()), ...ctx}),
})

export const ListMcpServersQuery = defineQuery({
  name: "agent.mcp.servers",
  version: 1,
  payload: t.object({...ctx}),
})

export const DiagnosticsQuery = defineQuery({
  name: "agent.diagnostics",
  version: 1,
  payload: t.object({...ctx}),
})

export const KillSwitchCommand = defineCommand({
  name: "agent.kill",
  version: 1,
  payload: t.object({target: t.string(), reason: t.string(), ...ctx}),
})

export const ReviveSwitchCommand = defineCommand({
  name: "agent.revive",
  version: 1,
  payload: t.object({target: t.string(), ...ctx}),
})

export const AuditVerifyQuery = defineQuery({
  name: "agent.audit.verify",
  version: 1,
  payload: t.object({...ctx}),
})

export const AuditExportQuery = defineQuery({
  name: "agent.audit.export",
  version: 1,
  payload: t.object({...ctx}),
})

export const RetentionPurgeCommand = defineCommand({
  name: "agent.retention.purge",
  version: 1,
  payload: t.object({...ctx}),
})

export const DsrExportQuery = defineQuery({
  name: "agent.dsr.export",
  version: 1,
  payload: t.object({...ctxWithoutPrincipal, principalId: t.string()}),
})

export const ReadinessQuery = defineQuery({
  name: "agent.readiness",
  version: 1,
  payload: t.object({evidence: t.optional(t.any()), ...ctx}),
})

export const AGENT_CONTRACTS = [
  RunAgentCommand,
  ApproveAgentCommand,
  CancelAgentCommand,
  ReplayAgentCommand,
  EvalAgentCommand,
  InspectRunQuery,
  TraceRunQuery,
  ListAgentsQuery,
  ListRunsQuery,
  ListApprovalsQuery,
  HandoffAgentCommand,
  DelegateAgentCommand,
  RevokeDelegationCommand,
  TrustMcpServerCommand,
  DiscoverMcpServerCommand,
  McpCallCommand,
  ListHandoffsQuery,
  ListDelegationsQuery,
  ListMcpServersQuery,
  DiagnosticsQuery,
  KillSwitchCommand,
  ReviveSwitchCommand,
  AuditVerifyQuery,
  AuditExportQuery,
  RetentionPurgeCommand,
  DsrExportQuery,
  ReadinessQuery,
]
