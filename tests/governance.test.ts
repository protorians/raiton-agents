import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {agentInput, makeKernel} from "./helpers.ts"
import {FakeAgentModel} from "../source/models.ts"
import {MemoryAgentsAdapter} from "../source/adapters/memory.ts"
import {createAgentKernel} from "../source/kernel.ts"
import {DEFAULT_AGENTS_CONFIG, resolveAgentsConfig} from "../source/config.ts"
import {AGENT_ERRORS} from "../source/errors.ts"
import {duplicateRoots} from "../source/instance.ts"
import {parseTraceparent} from "../source/observability.ts"
import {AgentsQueryResolver} from "../source/graphql/resolvers.ts"
import type {AgentsAdapter} from "../source/types.ts"

describe("observability", () => {
  it("propagates a W3C trace context and records metrics", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    const incoming = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
    const outcome = await kernel.run("assistant", {goal: "Bonjour", traceparent: incoming})

    expect(outcome.run.w3cTraceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736")
    expect(outcome.run.spanId).toHaveLength(16)
    expect(parseTraceparent(outcome.run.traceparent)).not.toBeNull()

    const snapshot = kernel.observability.snapshot()
    expect(snapshot.metrics.some(metric => metric.name === "agent.runs.started")).toBe(true)
    expect(snapshot.metrics.some(metric => metric.name === "agent.runs.completed")).toBe(true)
    expect(snapshot.logs.every(log => !JSON.stringify(log).includes("Bonjour"))).toBe(true)
  })

  it("never emits raw tenant labels and produces alerts", async () => {
    const kernel = await makeKernel()
    kernel.observability.inc("agent.test", {tenantId: "secret-tenant", runId: "run-1"})
    const metric = kernel.observability.snapshot().metrics.find(item => item.name === "agent.test")
    expect(metric?.labels.tenantId).toBeUndefined()
    expect(metric?.labels.runId).toBeUndefined()
    const alerts = kernel.observability.alerts({failureRate: 1, cost: 1_000, expiredApprovals: 100, activeKillSwitches: 2})
    expect(alerts.every(alert => alert.status === "firing")).toBe(true)
  })

  it("allocates nothing measurable when disabled", async () => {
    const kernel = await makeKernel({observability: {...DEFAULT_AGENTS_CONFIG.observability, enabled: false}})
    kernel.observability.inc("agent.disabled", {a: "b"})
    expect(kernel.observability.snapshot().metrics).toHaveLength(0)
    expect(kernel.observability.snapshot().logs).toHaveLength(0)
  })
})

describe("audit chain", () => {
  it("appends a verifiable chain and exports it", async () => {
    const kernel = await makeKernel()
    await kernel.audit.append({action: "test.one", subjectType: "test", subjectId: "1"})
    await kernel.audit.append({action: "test.two", subjectType: "test", subjectId: "2"})
    const verification = await kernel.audit.verify()
    expect(verification.valid).toBe(true)
    expect(verification.records).toBe(2)
    expect(verification.head).toHaveLength(64)

    const exported = await kernel.audit.export()
    expect(kernel.audit.verifyExport(exported).valid).toBe(true)
    expect(exported.records[1].previousHash).toBe(exported.records[0].hash)
  })

  it("detects a rewritten audit record", async () => {
    const kernel = await makeKernel()
    const record = await kernel.audit.append({action: "test.one", subjectType: "test"})
    await kernel.adapter.audits!.update(record.id, {action: "test.rewritten"})
    const verification = await kernel.audit.verify()
    expect(verification.valid).toBe(false)
    expect(verification.brokenAt).toBe(1)
    await expect(kernel.audit.assertChain()).rejects.toMatchObject({code: AGENT_ERRORS.AUDIT_CHAIN_BROKEN.code})
  })
})

describe("retention, legal hold and DSR", () => {
  it("cascades deletion with a proof and blocks it under legal hold", async () => {
    let now = Date.now()
    const kernel = await makeKernel({
      mode: "single",
      governance: {...DEFAULT_AGENTS_CONFIG.governance, retentionDays: {...DEFAULT_AGENTS_CONFIG.governance.retentionDays, runs: 1, steps: 1, traces: 1, memories: 1}},
    }, {now: () => now})
    await kernel.defineAgent(agentInput({tenantId: "tenant-a"}))
    const outcome = await kernel.run("assistant", {goal: "Bonjour", tenantId: "tenant-a", principalId: "alice"})
    await kernel.memory.remember({agentId: outcome.run.agentId, key: "k", content: "v", tenantId: "tenant-a", principalId: "alice"})

    const hold = await kernel.governance.placeLegalHold({scope: "tenant", tenantId: "tenant-a", reason: "enquête"})
    now += 2 * 86_400_000
    const blocked = await kernel.governance.purge(now)
    expect(blocked.removed).toBe(0)
    expect(blocked.held).toBeGreaterThan(0)
    expect(await kernel.adapter.runs.findById(outcome.run.id)).not.toBeNull()

    await kernel.governance.releaseLegalHold(hold.id)
    const purged = await kernel.governance.purge(now)
    expect(purged.removed).toBeGreaterThan(0)
    expect(await kernel.adapter.runs.findById(outcome.run.id)).toBeNull()
    expect(purged.proofHash).toHaveLength(64)
    expect((await kernel.audit.list({action: "retention.purged"})).length).toBeGreaterThanOrEqual(1)
  })

  it("exports, anonymizes and deletes a data subject with a proof", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    const outcome = await kernel.run("assistant", {goal: "Bonjour", principalId: "alice"})
    await kernel.memory.remember({agentId: outcome.run.agentId, key: "k", content: "secret-alice", principalId: "alice"})

    const exported = await kernel.governance.exportSubject({principalId: "alice", requestedBy: "officer"})
    expect(exported.request.status).toBe("completed")
    expect(JSON.stringify(exported.payload)).toContain(outcome.run.id)

    const anonymized = await kernel.governance.anonymizeSubject({principalId: "alice", requestedBy: "officer"})
    expect(anonymized.request.proof.some(item => item.anonymized > 0)).toBe(true)
    const run = await kernel.adapter.runs.findById(outcome.run.id)
    expect(run?.principalId).toStartWith("anon-")
    expect(run?.goal).toBe("[anonymisé]")

    const deleted = await kernel.governance.deleteSubject({principalId: "alice", requestedBy: "officer"})
    expect(deleted.request.status).toBe("completed")
    expect(await kernel.adapter.runs.findById(outcome.run.id)).toBeNull()
    expect(await kernel.adapter.memories.count({principalId: "alice"} as any)).toBe(0)
  })

  it("refuses a DSR deletion under legal hold", async () => {
    const kernel = await makeKernel()
    await kernel.governance.placeLegalHold({scope: "principal", principalId: "alice", reason: "litige"})
    const outcome = await kernel.governance.deleteSubject({principalId: "alice"})
    expect(outcome.request.status).toBe("refused")
    expect(outcome.request.reason).toContain("legal-hold")
  })
})

describe("quotas and backpressure", () => {
  it("refuses a tenant that exceeds its quota", async () => {
    const kernel = await makeKernel({
      mode: "multi",
      quotas: {...DEFAULT_AGENTS_CONFIG.quotas, tenantPerMinute: 1},
    }, {resolveContext: () => ({tenantId: "tenant-a"})})
    await kernel.defineAgent(agentInput({tenantId: "tenant-a"}))
    await kernel.run("assistant", {goal: "un", tenantId: "tenant-a"})
    await expect(kernel.run("assistant", {goal: "deux", tenantId: "tenant-a"})).rejects.toMatchObject({
      code: AGENT_ERRORS.SANDBOX_LIMIT.code,
      details: expect.objectContaining({dimension: "tenant"}),
    })
  })

  it("applies sandbox.maxConcurrency to concurrent runs", async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let started = false
    const kernel = await makeKernel({
      sandbox: {...DEFAULT_AGENTS_CONFIG.sandbox, maxConcurrency: 1},
      quotas: {...DEFAULT_AGENTS_CONFIG.quotas, backpressure: "reject"},
    }, {
      model: {
        name: "blocking",
        async complete() {
          started = true
          await gate
          return {final: "ok"}
        },
      },
    })
    await kernel.defineAgent(agentInput())
    const first = kernel.run("assistant", {goal: "un"})
    while (!started) await new Promise(resolve => setTimeout(resolve, 1))
    await expect(kernel.run("assistant", {goal: "deux"})).rejects.toMatchObject({
      code: AGENT_ERRORS.SANDBOX_LIMIT.code,
      details: expect.objectContaining({dimension: "concurrency"}),
    })
    release()
    expect((await first).run.status).toBe("completed")
  })
})

describe("durable kill switch", () => {
  it("survives a restart and is visible to another instance", async () => {
    const adapter = new MemoryAgentsAdapter()
    const config = resolveAgentsConfig({capabilities: [...DEFAULT_AGENTS_CONFIG.capabilities]})
    const first = createAgentKernel(config, {adapter})
    await first.defineAgent(agentInput())
    first.sandbox.kill("assistant", "incident")
    await new Promise(resolve => setTimeout(resolve, 5))

    const second = createAgentKernel(config, {adapter})
    const outcome = await second.run("assistant", {goal: "Bonjour"})
    expect(outcome.run.status).toBe("failed")
    expect(outcome.run.errorCode).toBe(AGENT_ERRORS.SANDBOX_LIMIT.code)
    expect((await second.sandbox.listActive()).length).toBeGreaterThan(0)

    second.sandbox.revive("assistant")
    await new Promise(resolve => setTimeout(resolve, 5))
    const third = createAgentKernel(config, {adapter})
    const revived = await third.run("assistant", {goal: "Bonjour"})
    expect(revived.run.status).toBe("completed")
  })
})

describe("size caps and traceable truncation", () => {
  it("fails closed when the goal exceeds its hard cap", async () => {
    const kernel = await makeKernel({limits: {...DEFAULT_AGENTS_CONFIG.limits, goal: 64}})
    await kernel.defineAgent(agentInput())
    await expect(kernel.run("assistant", {goal: "x".repeat(200)})).rejects.toMatchObject({
      code: AGENT_ERRORS.CONTEXT_LIMIT_EXCEEDED.code,
    })
  })

  it("marks truncated step content with its hash and original size", async () => {
    const kernel = await makeKernel({limits: {...DEFAULT_AGENTS_CONFIG.limits, stepContent: 64}}, {
      model: new FakeAgentModel([{final: "x".repeat(300), tokens: 1}]),
    })
    await kernel.defineAgent(agentInput())
    const outcome = await kernel.run("assistant", {goal: "Bonjour"})
    const final = outcome.steps.find(step => step.type === "final")!
    expect(final.truncated).toBe(true)
    expect(final.contentHash).toHaveLength(64)
    expect(final.originalLength).toBeGreaterThan(64)
    expect(outcome.trace?.steps.find(step => step.type === "final")?.truncated).toBe(true)
  })
})

describe("evaluation baselines", () => {
  it("publishes a baseline and blocks a regression gate", async () => {
    const kernel = await makeKernel({evals: {...DEFAULT_AGENTS_CONFIG.evals, gate: true, threshold: 0.8}})
    await kernel.defineAgent(agentInput())
    const first = await kernel.evaluate("assistant", {
      id: "golden",
      version: "1",
      scenarios: [{name: "salutation", goal: "Dis bonjour", expected: "bonjour"}],
    }, {gate: false, publishBaseline: true})
    expect(first.status).toBe("passed")
    expect(await kernel.evals.listBaselines()).toHaveLength(1)

    const second = await kernel.evaluate("assistant", {
      id: "golden",
      version: "1",
      scenarios: [{name: "salutation", goal: "Dis bonjour", expected: "bonjour"}],
    }, {gate: false})
    expect(second.baselineId).toBeTruthy()
    expect(second.comparison?.baselineId).toBe(second.baselineId!)
    expect(kernel.evals.exportReport(second)).toContain("\"score\"")
  })

  it("fails closed when a baseline is required but absent", async () => {
    const kernel = await makeKernel({evals: {...DEFAULT_AGENTS_CONFIG.evals, requireBaseline: true}})
    await kernel.defineAgent(agentInput())
    await expect(kernel.evaluate("assistant", [{name: "s", goal: "Dis bonjour"}], {gate: false}))
      .rejects.toMatchObject({code: AGENT_ERRORS.EVAL_BASELINE_MISSING.code})
  })
})

describe("outbox and jobs", () => {
  it("deduplicates, retries and dead-letters messages", async () => {
    let now = Date.parse("2026-01-01T00:00:00.000Z")
    const kernel = await makeKernel({jobs: {...DEFAULT_AGENTS_CONFIG.jobs, maxAttempts: 1, retryDelayMs: 0}}, {now: () => now})
    const first = await kernel.outbox.enqueue("test", {a: 1}, {deduplicationKey: "dedupe"})
    const second = await kernel.outbox.enqueue("test", {a: 2}, {deduplicationKey: "dedupe"})
    expect(second.id).toBe(first.id)

    const outcome = await kernel.outbox.dispatch(() => { throw new Error("boom") })
    expect(outcome.deadLettered).toBe(1)
    const dead = await kernel.outbox.deadLetters()
    expect(dead).toHaveLength(1)
    expect(dead[0].lastError).toContain("boom")

    const replayed = await kernel.outbox.replayDeadLetter(dead[0].id)
    expect(replayed?.status).toBe("pending")
    now += 1
    const retried = await kernel.outbox.dispatch(async () => {})
    expect(retried.processed).toBe(1)
  })

  it("journals lifecycle events in the outbox", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    await kernel.run("assistant", {goal: "Bonjour"})
    const stats = await kernel.outbox.stats()
    expect(stats.dispatched).toBeGreaterThan(0)
  })
})

describe("approval quorum", () => {
  it("requires distinct approvers before resuming", async () => {
    const kernel = await makeKernel({
      approval: {...DEFAULT_AGENTS_CONFIG.approval, quorum: 2},
    }, {
      model: new FakeAgentModel([
        {toolCall: {name: "publish", arguments: {title: "x"}}},
        {final: "publié"},
      ]),
    })
    await kernel.tools.register({
      name: "publish",
      description: "Publie",
      sensitive: true,
      inputSchema: {type: "object", properties: {title: {type: "string"}}, required: ["title"]},
      handler: (input: any) => ({published: input.title}),
    })
    await kernel.defineAgent(agentInput({tools: ["publish"]}))
    const pending = await kernel.run("assistant", {goal: "Publie"})
    expect(pending.approval?.quorum).toBe(2)

    const first = await kernel.approve(pending.approval!.id, {decision: "approved", decidedBy: "reviewer-1"})
    expect(first.run.status).toBe("awaiting_approval")
    expect(first.approval?.status).toBe("pending")
    expect(first.approval?.decisions).toHaveLength(1)

    const repeated = await kernel.approve(pending.approval!.id, {decision: "approved", decidedBy: "reviewer-1"})
    expect(repeated.approval?.decisions).toHaveLength(1)

    const second = await kernel.approve(pending.approval!.id, {decision: "approved", decidedBy: "reviewer-2"})
    expect(second.run.status).toBe("completed")
    expect(second.approval).toBeNull()
  })

  it("denies immediately when any approver denies", async () => {
    const kernel = await makeKernel({approval: {...DEFAULT_AGENTS_CONFIG.approval, quorum: 2}})
    await kernel.tools.register({
      name: "publish",
      sensitive: true,
      inputSchema: {type: "object", properties: {}},
      handler: () => "ok",
    })
    await kernel.defineAgent(agentInput({tools: ["publish"]}))
    // No model tool call is needed: build the approval directly through the service.
    const agent = await kernel.registry.get("assistant")
    const approval = await kernel.approvals.request({
      runId: "run-quorum",
      agentId: agent.id,
      toolName: "publish",
      args: {},
      quorum: 2,
    })
    const denied = await kernel.approvals.decide(approval.id, {decision: "denied", decidedBy: "reviewer-1"})
    expect(denied.status).toBe("denied")
  })
})

describe("adapter matrix, diagnostics and surfaces", () => {
  it("fails closed on an incomplete adapter", () => {
    const adapter = new MemoryAgentsAdapter()
    const incomplete = adapter as unknown as AgentsAdapter
    ;(incomplete as any).runs = {findById: async () => null}
    expect(() => createAgentKernel(resolveAgentsConfig({}), {adapter: incomplete})).toThrow()
  })

  it("exposes diagnostics without secrets, Studio resources and GraphQL resolvers", async () => {
    const kernel = await makeKernel()
    const health = await kernel.health()
    expect(health.diagnostics?.model).toBeTruthy()
    expect(health.diagnostics?.adapterOperations?.transactional).toBe(true)
    expect(health.checks.some(check => check.name === "audit-chain")).toBe(true)
    expect(kernel.studio().length).toBeGreaterThan(5)
    expect(AgentsQueryResolver).toBeDefined()
  })

  it("detects duplicate physical packages idempotently", () => {
    expect(duplicateRoots(["/tmp/one", "/tmp/one"])).toHaveLength(0)
    expect(duplicateRoots(["/tmp/one", "/tmp/two"])).toHaveLength(2)
  })

  it("keeps the contract snapshot stable", async () => {
    const {stableContractSnapshot} = await import("../source/manifest.ts")
    const snapshot = JSON.parse(stableContractSnapshot())
    expect(snapshot.module).toBe("@raiton/agents")
    expect(snapshot.contracts.length).toBeGreaterThan(10)
    expect(JSON.stringify(snapshot)).not.toContain("secret")
  })
})
