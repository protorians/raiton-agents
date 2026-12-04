import {Authenticate, CurrentUser, Public} from "raiton/auth"
import {Body, Controllable, Get, HealthCheck, Param, Post, Query, Req} from "raiton/framework"
import {Input, Output} from "raiton/contracts"
import type {AuthPrincipal} from "raiton/types"
import {AgentRuntime} from "../kernel.ts"
import {idempotencyKey, requestContext, run} from "../http/helpers.ts"
import {agentsHealth} from "../plugin.ts"
import {AGENT_ERRORS, AgentError} from "../errors.ts"
import {CONTRACT_VERSION} from "../config.ts"
import {
  ApproveBody,
  CancelBody,
  DelegateBody,
  EvalBody,
  HandoffBody,
  McpCallBody,
  McpDiscoverBody,
  McpTrustBody,
  ReplayBody,
  RevokeDelegationBody,
  RunBody,
  View,
} from "../http/contracts.ts"

function agents() {
  return AgentRuntime.require()
}

@Controllable("/agents")
export class AgentsController {
  @Get("/health")
  @Public()
  @HealthCheck({summary: "Santé de @raiton/agents"})
  @Output(View)
  health() {
    return run(async () => agentsHealth())
  }

  @Get("/capabilities")
  @Authenticate("jwt")
  @Output(View)
  capabilities() {
    return run(async () => {
      const kernel = agents()
      return {
        capabilities: kernel.config.capabilities,
        adapter: kernel.adapter.name,
        contractVersion: CONTRACT_VERSION,
      }
    })
  }

  @Get("/definitions")
  @Authenticate("jwt")
  @Output(View)
  definitions(@Req() req: any, @Query("status") status?: string) {
    return run(async () => agents().listAgents({
      status: status as any,
      tenantId: requestContext(req).tenantId,
    }))
  }

  @Get("/runs")
  @Authenticate("jwt")
  @Output(View)
  runs(@Req() req: any, @Query("agentId") agentId?: string, @Query("status") status?: string, @Query("limit") limit?: string) {
    return run(async () => {
      const context = requestContext(req)
      return agents().runner.listRuns({
        agentId,
        status: status as any,
        tenantId: context.tenantId,
        limit: limit ? Number(limit) : undefined,
      })
    })
  }

  @Get("/runs/:id")
  @Authenticate("jwt")
  @Output(View)
  inspect(@Param("id") id: string, @Req() req: any) {
    return run(async () => agents().inspect(id, {tenantId: requestContext(req).tenantId}))
  }

  @Post("/run")
  @Authenticate("jwt")
  @Input(RunBody)
  @Output(View)
  start(@Body() body: any, @Req() req: any) {
    return run(async () => {
      const context = requestContext(req)
      return agents().run(body.agent, {
        goal: body.goal,
        input: body.input,
        budget: body.budget,
        delegationToken: body.delegationToken,
        ...context,
        idempotencyKey: idempotencyKey(req),
      })
    })
  }

  @Get("/approvals")
  @Authenticate("jwt")
  @Output(View)
  approvals(@Req() req: any, @Query("agentId") agentId?: string) {
    return run(async () => {
      const context = requestContext(req)
      return agents().approvals.listPending({tenantId: context.tenantId, agentId})
    })
  }

  @Post("/approvals/:id/decide")
  @Authenticate("jwt")
  @Input(ApproveBody)
  @Output(View)
  decide(@Param("id") id: string, @Body() body: any, @CurrentUser() principal: AuthPrincipal) {
    return run(async () => {
      if (!principal?.id) throw new AgentError(AGENT_ERRORS.IDENTITY_REQUIRED, {operation: "approve"})
      return agents().approve(id, {
        decision: body.decision,
        reason: body.reason,
        decidedBy: principal.id,
        tenantId: (principal as any)?.attributes?.tenantId ?? null,
      })
    })
  }

  @Post("/runs/:id/cancel")
  @Authenticate("jwt")
  @Input(CancelBody)
  @Output(View)
  cancel(@Param("id") id: string, @Body() body: any, @Req() req: any) {
    return run(async () => agents().cancel(id, body?.reason, {tenantId: requestContext(req).tenantId}))
  }

  @Post("/replay")
  @Authenticate("jwt")
  @Input(ReplayBody)
  @Output(View)
  replay(@Body() body: any, @Req() req: any) {
    return run(async () => agents().replay(body.runId, {
      mode: body.mode,
      context: {tenantId: requestContext(req).tenantId},
    }))
  }

  @Post("/handoff")
  @Authenticate("jwt")
  @Input(HandoffBody)
  @Output(View)
  handoff(@Body() body: any, @Req() req: any) {
    return run(async () => agents().handoff(body.parentRunId, {
      target: body.target,
      goal: body.goal,
      input: body.input,
      budget: body.budget,
      budgetMode: body.budgetMode,
      failureOwner: body.failureOwner,
      context: requestContext(req),
    }))
  }

  @Get("/handoffs")
  @Authenticate("jwt")
  @Output(View)
  handoffs(@Req() req: any, @Query("parentRunId") parentRunId?: string) {
    return run(async () => agents().handoffService.list({
      parentRunId,
      tenantId: requestContext(req).tenantId,
    }))
  }

  @Get("/delegations")
  @Authenticate("jwt")
  @Output(View)
  delegations(@Req() req: any, @Query("subjectId") subjectId?: string) {
    return run(async () => agents().delegation.list({
      subjectId,
      tenantId: requestContext(req).tenantId,
    }))
  }

  @Post("/delegations")
  @Authenticate("jwt")
  @Input(DelegateBody)
  @Output(View)
  delegate(@Body() body: any, @Req() req: any) {
    return run(async () => {
      const context = requestContext(req)
      return agents().delegate({
        subjectId: body.subjectId,
        actorId: body.actorId ?? context.actorId,
        agentId: body.agentId,
        audience: body.audience,
        scopes: body.scopes,
        subjectScopes: body.subjectScopes ?? context.scopes,
        ttlSeconds: body.ttlSeconds,
        parentJti: body.parentJti,
        tenantId: context.tenantId,
      })
    })
  }

  @Post("/delegations/revoke")
  @Authenticate("jwt")
  @Input(RevokeDelegationBody)
  @Output(View)
  revokeDelegation(@Body() body: any) {
    return run(async () => agents().revokeDelegation(body.jti))
  }

  @Get("/mcp/servers")
  @Authenticate("jwt")
  @Output(View)
  mcpServers(@Req() req: any) {
    return run(async () => agents().mcpClient.listServers(requestContext(req).tenantId))
  }

  @Post("/mcp/servers")
  @Authenticate("jwt")
  @Input(McpTrustBody)
  @Output(View)
  trustMcpServer(@Body() body: any, @Req() req: any) {
    return run(async () => agents().trustMcpServer({
      name: body.name,
      description: body.description,
      transport: body.transport,
      endpoint: body.endpoint,
      allowedTools: body.allowedTools,
      sensitiveTools: body.sensitiveTools,
      scopes: body.scopes,
      quotaPerMinute: body.quotaPerMinute,
      timeoutMs: body.timeoutMs,
      schemaPolicy: body.schemaPolicy,
      tenantId: requestContext(req).tenantId,
    }))
  }

  @Post("/mcp/discover")
  @Authenticate("jwt")
  @Input(McpDiscoverBody)
  @Output(View)
  discoverMcp(@Body() body: any, @Req() req: any) {
    return run(async () => {
      const tenantId = requestContext(req).tenantId
      if (body.registerTools) {
        const tools = await agents().registerMcpTools(body.name, {tenantId})
        return {server: body.name, tools}
      }
      return agents().discoverMcpServer(body.name, {tenantId})
    })
  }

  @Post("/mcp/call")
  @Authenticate("jwt")
  @Input(McpCallBody)
  @Output(View)
  callMcp(@Body() body: any, @Req() req: any) {
    return run(async () => agents().mcpCall(body.name, body.args ?? {}, requestContext(req)))
  }

  @Post("/eval")
  @Authenticate("jwt")
  @Input(EvalBody)
  @Output(View)
  evaluate(@Body() body: any, @Req() req: any) {
    return run(async () => {
      const context = requestContext(req)
      return agents().evaluate(body.agent, body.scenarios, {tenantId: context.tenantId, gate: body.gate})
    })
  }
}
