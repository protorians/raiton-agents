import {Authenticate, CurrentUser, Public} from "raiton/auth"
import {Body, Controllable, Get, HealthCheck, Param, Post, Query, Req} from "raiton/framework"
import {Input, Output} from "raiton/contracts"
import type {AuthPrincipal} from "raiton/types"
import {AgentRuntime} from "../kernel.ts"
import {idempotencyKey, requestContext, run} from "../http/helpers.ts"
import {agentsHealth} from "../plugin.ts"
import {ApproveBody, CancelBody, EvalBody, ReplayBody, RunBody, View} from "../http/contracts.ts"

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
        contractVersion: "1.0.0",
      }
    })
  }

  @Get("/definitions")
  @Authenticate("jwt")
  @Output(View)
  definitions(@Query("status") status?: string) {
    return run(async () => agents().listAgents({status: status as any}))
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
  inspect(@Param("id") id: string) {
    return run(async () => agents().inspect(id))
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
        ...context,
        scopes: [...(context.scopes ?? []), ...(body.scopes ?? [])],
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
    return run(async () => agents().approve(id, {
      decision: body.decision,
      reason: body.reason,
      decidedBy: principal?.id ?? body.decidedBy,
      tenantId: (principal as any)?.attributes?.tenantId ?? null,
    }))
  }

  @Post("/runs/:id/cancel")
  @Authenticate("jwt")
  @Input(CancelBody)
  @Output(View)
  cancel(@Param("id") id: string, @Body() body: any) {
    return run(async () => agents().cancel(id, body?.reason))
  }

  @Post("/replay")
  @Authenticate("jwt")
  @Input(ReplayBody)
  @Output(View)
  replay(@Body() body: any) {
    return run(async () => agents().replay(body.runId))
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
