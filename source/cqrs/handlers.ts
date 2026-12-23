import {CommandHandler, QueryHandler} from "raiton/cqrs"
import {Hookable} from "raiton/framework"
import {AgentRuntime, type AgentKernel} from "../kernel.ts"
import type {AgentContext, AgentRunOptions} from "../types.ts"
import {AGENT_ERRORS, AgentError} from "../errors.ts"
import {evaluateReadiness, type ReadinessEvidence} from "../readiness.ts"
import {signingKeyFromEnv} from "../attestation.ts"
import * as C from "./contracts.ts"

function currentKernel(): AgentKernel {
  return AgentRuntime.require()
}

async function contextOf(kernel: AgentKernel, payload: Record<string, any>): Promise<AgentContext> {
  return kernel.resolveContext(payload)
}

async function runOptions(kernel: AgentKernel, payload: Record<string, any>): Promise<AgentRunOptions> {
  return {
    goal: payload.goal,
    input: payload.input,
    ...(await contextOf(kernel, payload)),
    idempotencyKey: payload.idempotencyKey,
    budget: payload.budget,
    delegationToken: payload.delegationToken,
    traceparent: payload.traceparent,
  }
}

@Hookable()
@CommandHandler(C.RunAgentCommand)
export class RunAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    return kernel.run(message.payload.agent, await runOptions(kernel, message.payload))
  }
}

@Hookable()
@CommandHandler(C.ApproveAgentCommand)
export class ApproveAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    if (!["approved", "denied"].includes(message.payload.decision)) {
      throw new AgentError(AGENT_ERRORS.AGENT_INVALID, {field: "decision", value: message.payload.decision})
    }
    const context = await contextOf(kernel, message.payload)
    return kernel.approve(message.payload.approvalId, {
      decision: message.payload.decision,
      reason: message.payload.reason,
      decidedBy: context.actorId ?? context.principalId ?? null,
      tenantId: context.tenantId ?? null,
    }, {context})
  }
}

@Hookable()
@CommandHandler(C.CancelAgentCommand)
export class CancelAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.cancel(message.payload.runId, message.payload.reason, {tenantId: context.tenantId ?? null})
  }
}

@Hookable()
@CommandHandler(C.ReplayAgentCommand)
export class ReplayAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.replay(message.payload.runId, {
      mode: message.payload.mode,
      context: {tenantId: context.tenantId ?? null},
    })
  }
}

@Hookable()
@CommandHandler(C.EvalAgentCommand)
export class EvalAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.evaluate(message.payload.agent, message.payload.scenarios, {
      tenantId: context.tenantId ?? null,
      gate: message.payload.gate,
      baselineId: message.payload.baselineId,
      requireBaseline: message.payload.requireBaseline,
      publishBaseline: message.payload.publishBaseline,
      publishedBy: context.actorId ?? context.principalId ?? null,
    })
  }
}

@Hookable()
@QueryHandler(C.InspectRunQuery)
export class InspectRunHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.inspect(message.payload.runId, {tenantId: context.tenantId ?? null})
  }
}

@Hookable()
@QueryHandler(C.TraceRunQuery)
export class TraceRunHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.traces.get(message.payload.runId, {tenantId: context.tenantId ?? null})
  }
}

@Hookable()
@QueryHandler(C.ListAgentsQuery)
export class ListAgentsHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.listAgents({
      status: message.payload.status,
      tenantId: context.tenantId ?? null,
    })
  }
}

@Hookable()
@QueryHandler(C.ListRunsQuery)
export class ListRunsHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.runner.listRuns({
      agentId: message.payload.agentId,
      status: message.payload.status,
      tenantId: context.tenantId ?? null,
      limit: message.payload.limit,
    })
  }
}

@Hookable()
@QueryHandler(C.ListApprovalsQuery)
export class ListApprovalsHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.approvals.listPending({
      tenantId: context.tenantId ?? null,
      agentId: message.payload.agentId,
    })
  }
}

@Hookable()
@CommandHandler(C.HandoffAgentCommand)
export class HandoffAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.handoff(message.payload.parentRunId, {
      target: message.payload.target,
      goal: message.payload.goal,
      input: message.payload.input,
      budget: message.payload.budget,
      budgetMode: message.payload.budgetMode,
      failureOwner: message.payload.failureOwner,
      context,
    })
  }
}

@Hookable()
@CommandHandler(C.DelegateAgentCommand)
export class DelegateAgentHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.delegate({
      subjectId: message.payload.subjectId,
      actorId: context.actorId ?? message.payload.delegatedActorId,
      agentId: message.payload.agentId,
      audience: message.payload.audience,
      scopes: message.payload.requestedScopes,
      subjectScopes: message.payload.subjectScopes,
      ttlSeconds: message.payload.ttlSeconds,
      parentJti: message.payload.parentJti,
      tenantId: context.tenantId ?? null,
    })
  }
}

@Hookable()
@CommandHandler(C.RevokeDelegationCommand)
export class RevokeDelegationHandler {
  async handle(message: any) {
    return currentKernel().revokeDelegation(message.payload.jti)
  }
}

@Hookable()
@CommandHandler(C.TrustMcpServerCommand)
export class TrustMcpServerHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.trustMcpServer({
      name: message.payload.name,
      description: message.payload.description,
      transport: message.payload.transport,
      endpoint: message.payload.endpoint,
      allowedTools: message.payload.allowedTools,
      sensitiveTools: message.payload.sensitiveTools,
      scopes: message.payload.allowedScopes,
      quotaPerMinute: message.payload.quotaPerMinute,
      timeoutMs: message.payload.timeoutMs,
      schemaPolicy: message.payload.schemaPolicy,
      tenantId: context.tenantId ?? null,
    })
  }
}

@Hookable()
@CommandHandler(C.DiscoverMcpServerCommand)
export class DiscoverMcpServerHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    if (message.payload.registerTools) {
      const tools = await kernel.registerMcpTools(message.payload.name, {tenantId: context.tenantId ?? null})
      return {server: message.payload.name, tools}
    }
    return kernel.discoverMcpServer(message.payload.name, {tenantId: context.tenantId ?? null})
  }
}

@Hookable()
@CommandHandler(C.McpCallCommand)
export class McpCallHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.mcpCall(message.payload.name, message.payload.args ?? {}, context)
  }
}

@Hookable()
@QueryHandler(C.ListHandoffsQuery)
export class ListHandoffsHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.handoffService.list({
      parentRunId: message.payload.parentRunId,
      tenantId: context.tenantId ?? null,
    })
  }
}

@Hookable()
@QueryHandler(C.ListDelegationsQuery)
export class ListDelegationsHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.delegation.list({
      subjectId: message.payload.subjectId,
      tenantId: context.tenantId ?? null,
    })
  }
}

@Hookable()
@QueryHandler(C.ListMcpServersQuery)
export class ListMcpServersHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.mcpClient.listServers(context.tenantId ?? null)
  }
}

@Hookable()
@QueryHandler(C.DiagnosticsQuery)
export class DiagnosticsHandler {
  async handle(_message?: any) {
    return currentKernel().health()
  }
}

@Hookable()
@CommandHandler(C.KillSwitchCommand)
export class KillSwitchHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.sandbox.kill(message.payload.target, message.payload.reason, {
      tenantId: context.tenantId ?? null,
      activatedBy: context.actorId ?? context.principalId ?? null,
    })
  }
}

@Hookable()
@CommandHandler(C.ReviveSwitchCommand)
export class ReviveSwitchHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.sandbox.revive(message.payload.target, {actorId: context.actorId ?? context.principalId ?? null})
  }
}

@Hookable()
@QueryHandler(C.AuditVerifyQuery)
export class AuditVerifyHandler {
  async handle(_message?: any) {
    return currentKernel().audit.verify()
  }
}

@Hookable()
@QueryHandler(C.AuditExportQuery)
export class AuditExportHandler {
  async handle(_message?: any) {
    return currentKernel().audit.export()
  }
}

@Hookable()
@CommandHandler(C.RetentionPurgeCommand)
export class RetentionPurgeHandler {
  async handle(_message?: any) {
    return currentKernel().governance.purge()
  }
}

@Hookable()
@QueryHandler(C.DsrExportQuery)
export class DsrExportHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    const context = await contextOf(kernel, message.payload)
    return kernel.governance.exportSubject({
      principalId: message.payload.principalId,
      tenantId: message.payload.tenantId ?? context.tenantId ?? null,
      requestedBy: context.actorId ?? context.principalId ?? null,
    })
  }
}

@Hookable()
@QueryHandler(C.ReadinessQuery)
export class ReadinessHandler {
  async handle(message: any) {
    const kernel = currentKernel()
    return evaluateReadiness(
      (message.payload.evidence ?? {}) as ReadinessEvidence,
      kernel.config,
      {key: signingKeyFromEnv()},
    )
  }
}
