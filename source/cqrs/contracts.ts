import {defineCommand, defineQuery, t} from "raiton/contracts"

const ctx = {
  tenantId: t.optional(t.string()),
  principalId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
  idempotencyKey: t.optional(t.string()),
  scopes: t.optional(t.array(t.string())),
}

export const RunAgentCommand = defineCommand({
  name: "agent.run",
  version: 1,
  payload: t.object({
    agent: t.string(),
    goal: t.string(),
    input: t.optional(t.any()),
    budget: t.optional(t.any()),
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
  payload: t.object({runId: t.string(), ...ctx}),
})

export const EvalAgentCommand = defineCommand({
  name: "agent.eval",
  version: 1,
  payload: t.object({
    agent: t.string(),
    scenarios: t.any(),
    gate: t.optional(t.boolean()),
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
]
