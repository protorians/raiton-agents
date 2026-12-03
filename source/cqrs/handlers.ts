import {CommandHandler, QueryHandler} from "raiton/cqrs"
import {AgentRuntime, type AgentKernel} from "../kernel.ts"
import type {AgentContext, AgentRunOptions} from "../types.ts"
import {AGENT_ERRORS, AgentError} from "../errors.ts"
import * as C from "./contracts.ts"

function kernel(): AgentKernel {
  return AgentRuntime.require()
}

function contextOf(payload: Record<string, any>): AgentContext {
  return {
    tenantId: payload.tenantId,
    principalId: payload.principalId,
    actorId: payload.actorId,
    correlationId: payload.correlationId,
    scopes: payload.scopes ?? [],
  }
}

function runOptions(payload: Record<string, any>): AgentRunOptions {
  return {
    goal: payload.goal,
    input: payload.input,
    ...contextOf(payload),
    idempotencyKey: payload.idempotencyKey,
    budget: payload.budget,
  }
}

@CommandHandler(C.RunAgentCommand)
export class RunAgentHandler {
  async handle(message: any) {
    return kernel().run(message.payload.agent, runOptions(message.payload))
  }
}

@CommandHandler(C.ApproveAgentCommand)
export class ApproveAgentHandler {
  async handle(message: any) {
    if (!["approved", "denied"].includes(message.payload.decision)) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "decision", value: message.payload.decision})
    }
    return kernel().approve(message.payload.approvalId, {
      decision: message.payload.decision,
      reason: message.payload.reason,
      decidedBy: message.payload.decidedBy,
      tenantId: message.payload.tenantId,
    })
  }
}

@CommandHandler(C.CancelAgentCommand)
export class CancelAgentHandler {
  async handle(message: any) {
    return kernel().cancel(message.payload.runId, message.payload.reason)
  }
}

@CommandHandler(C.ReplayAgentCommand)
export class ReplayAgentHandler {
  async handle(message: any) {
    return kernel().replay(message.payload.runId)
  }
}

@CommandHandler(C.EvalAgentCommand)
export class EvalAgentHandler {
  async handle(message: any) {
    return kernel().evaluate(message.payload.agent, message.payload.scenarios, {
      tenantId: message.payload.tenantId,
      gate: message.payload.gate,
    })
  }
}

@QueryHandler(C.InspectRunQuery)
export class InspectRunHandler {
  async handle(message: any) {
    return kernel().inspect(message.payload.runId)
  }
}

@QueryHandler(C.TraceRunQuery)
export class TraceRunHandler {
  async handle(message: any) {
    return kernel().traces.get(message.payload.runId)
  }
}

@QueryHandler(C.ListAgentsQuery)
export class ListAgentsHandler {
  async handle(message: any) {
    return kernel().listAgents({
      status: message.payload.status,
      tenantId: message.payload.tenantId,
    })
  }
}

@QueryHandler(C.ListRunsQuery)
export class ListRunsHandler {
  async handle(message: any) {
    return kernel().runner.listRuns({
      agentId: message.payload.agentId,
      status: message.payload.status,
      tenantId: message.payload.tenantId,
      limit: message.payload.limit,
    })
  }
}

@QueryHandler(C.ListApprovalsQuery)
export class ListApprovalsHandler {
  async handle(message: any) {
    return kernel().approvals.listPending({
      tenantId: message.payload.tenantId,
      agentId: message.payload.agentId,
    })
  }
}
