import "reflect-metadata"
import {Arg, GqlCurrentUser, Mutation, Query, Resolver} from "raiton/graphql"
import {t} from "raiton/contracts"
import type {AuthPrincipal} from "raiton/types"
import {Hookable} from "raiton/framework"
import {AgentRuntime} from "../kernel.ts"
import type {AgentContext} from "../types.ts"
import {evaluateReadiness, type ReadinessEvidence} from "../readiness.ts"
import {signingKeyFromEnv} from "../attestation.ts"

function kernel() {
  return AgentRuntime.require()
}

function contextOf(principal: AuthPrincipal | null | undefined): AgentContext {
  const attributes = (principal as any)?.attributes ?? {}
  return {
    principalId: principal?.id ?? null,
    actorId: principal?.id ?? null,
    tenantId: attributes.tenantId ?? null,
    correlationId: attributes.correlationId ?? null,
    scopes: Array.isArray(attributes.scopes) ? attributes.scopes : [],
  }
}

/**
 * GraphQL surface. Every resolver delegates to the same kernel service used by
 * REST, CQRS, MCP and the CLI; none of them re-implements business logic.
 */
@Hookable()
@Resolver("AgentsQuery")
export class AgentsQueryResolver {
  @Query("agents", {description: "Liste les définitions d'agents", args: {status: {name: "status", schema: t.optional(t.string())}, tenantId: {name: "tenantId", schema: t.optional(t.string())}}, scopes: ["agents:read"]})
  agents(
    _source: unknown,
    @Arg("status", t.optional(t.string())) status?: string,
    @Arg("tenantId", t.optional(t.string())) tenantId?: string,
  ) {
    return kernel().listAgents({status: status as any, tenantId: tenantId ?? null})
  }

  @Query("runs", {description: "Liste les exécutions", scopes: ["agents:read"]})
  runs(
    _source: unknown,
    @Arg("agentId", t.optional(t.string())) agentId?: string,
    @Arg("tenantId", t.optional(t.string())) tenantId?: string,
    @Arg("limit", t.optional(t.number())) limit?: number,
  ) {
    return kernel().runner.listRuns({agentId, tenantId: tenantId ?? null, limit})
  }

  @Query("inspectRun", {description: "Inspecte un run, ses étapes et sa trace", scopes: ["agents:read"]})
  inspectRun(
    _source: unknown,
    @Arg("runId", t.string()) runId: string,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().inspect(runId, {tenantId: contextOf(principal).tenantId})
  }

  @Query("approvals", {description: "Liste les approbations en attente", scopes: ["agents:read"]})
  approvals(
    _source: unknown,
    @Arg("tenantId", t.optional(t.string())) tenantId?: string,
    @Arg("agentId", t.optional(t.string())) agentId?: string,
  ) {
    return kernel().approvals.listPending({tenantId: tenantId ?? null, agentId})
  }

  @Query("trace", {description: "Trace append-only d'un run", scopes: ["agents:read"]})
  trace(
    _source: unknown,
    @Arg("runId", t.string()) runId: string,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().traces.get(runId, {tenantId: contextOf(principal).tenantId})
  }

  @Query("evaluations", {description: "Historique des évaluations", scopes: ["agents:read"]})
  evaluations(
    _source: unknown,
    @Arg("agentId", t.optional(t.string())) agentId?: string,
  ) {
    return kernel().evals.list(agentId)
  }

  @Query("diagnostics", {description: "Diagnostic sans secret ni PII", scopes: ["agents:read"]})
  diagnostics() {
    return kernel().health()
  }

  @Query("auditTrail", {description: "Piste d'audit vérifiable", scopes: ["agents:read"]})
  auditTrail(
    _source: unknown,
    @Arg("tenantId", t.optional(t.string())) tenantId?: string,
    @Arg("limit", t.optional(t.number())) limit?: number,
  ) {
    return kernel().audit.list({tenantId: tenantId ?? null, limit})
  }

  @Query("retention", {description: "Matrice de rétention par entité", scopes: ["agents:read"]})
  retention() {
    return kernel().governance.retentionMatrix()
  }

  @Query("readiness", {description: "Porte de readiness release et validations externes", scopes: ["agents:read"]})
  readiness(
    _source: unknown,
    @Arg("evidence", t.optional(t.any())) evidence: ReadinessEvidence | undefined,
  ) {
    return evaluateReadiness(evidence ?? {}, kernel().config, {key: signingKeyFromEnv()})
  }
}

@Hookable()
@Resolver("AgentsMutation")
export class AgentsMutationResolver {
  @Mutation("runAgent", {description: "Exécute un agent", scopes: ["agents:run"]})
  runAgent(
    _source: unknown,
    @Arg("agent", t.string()) agent: string,
    @Arg("goal", t.string()) goal: string,
    @Arg("input", t.optional(t.any())) input: Record<string, unknown> | undefined,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().run(agent, {...contextOf(principal), goal, input: input as any})
  }

  @Mutation("approveAgent", {description: "Tranche une approbation", scopes: ["agents:approve"]})
  approveAgent(
    _source: unknown,
    @Arg("approvalId", t.string()) approvalId: string,
    @Arg("decision", t.string()) decision: string,
    @Arg("reason", t.optional(t.string())) reason: string | undefined,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    const context = contextOf(principal)
    return kernel().approve(approvalId, {
      decision: decision === "approved" ? "approved" : "denied",
      decidedBy: context.actorId ?? null,
      reason: reason ?? null,
      tenantId: context.tenantId ?? null,
    }, {context})
  }

  @Mutation("cancelRun", {description: "Annule un run", scopes: ["agents:control"]})
  cancelRun(
    _source: unknown,
    @Arg("runId", t.string()) runId: string,
    @Arg("reason", t.optional(t.string())) reason: string | undefined,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().cancel(runId, reason, {tenantId: contextOf(principal).tenantId})
  }

  @Mutation("replayRun", {description: "Rejoue un run", scopes: ["agents:replay"]})
  replayRun(
    _source: unknown,
    @Arg("runId", t.string()) runId: string,
    @Arg("mode", t.optional(t.string())) mode: string | undefined,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().replay(runId, {mode: mode === "live" ? "live" : "strict", context: {tenantId: contextOf(principal).tenantId}})
  }

  @Mutation("evaluateAgent", {description: "Évalue un agent", scopes: ["agents:run"]})
  evaluateAgent(
    _source: unknown,
    @Arg("agent", t.string()) agent: string,
    @Arg("scenarios", t.any()) scenarios: unknown,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().evaluate(agent, scenarios, {tenantId: contextOf(principal).tenantId})
  }

  @Mutation("activateKillSwitch", {description: "Active un arrêt d'urgence durable", scopes: ["agents:control"]})
  activateKillSwitch(
    _source: unknown,
    @Arg("target", t.string()) target: string,
    @Arg("reason", t.string()) reason: string,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().sandbox.kill(target, reason, {activatedBy: principal?.id ?? null})
  }

  @Mutation("releaseKillSwitch", {description: "Réactive une cible après incident", scopes: ["agents:control"]})
  releaseKillSwitch(
    _source: unknown,
    @Arg("target", t.string()) target: string,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().sandbox.revive(target, {actorId: principal?.id ?? null})
  }

  @Mutation("dsrExport", {description: "Export DSR d'un principal", scopes: ["agents:control"]})
  dsrExport(
    _source: unknown,
    @Arg("principalId", t.string()) principalId: string,
    @Arg("tenantId", t.optional(t.string())) tenantId: string | undefined,
    @GqlCurrentUser() principal: AuthPrincipal,
  ) {
    return kernel().governance.exportSubject({principalId, tenantId: tenantId ?? null, requestedBy: principal?.id ?? null})
  }
}
