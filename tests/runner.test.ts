import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {makeKernel, agentInput} from "./helpers.ts"
import {FakeAgentModel} from "../source/models.ts"

describe("agent runner", () => {
  it("completes a deterministic run and records a trace", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    const outcome = await kernel.run("assistant", {goal: "Bonjour"})
    expect(outcome.run.status).toBe("completed")
    expect(outcome.result).toContain("Bonjour")
    expect(outcome.steps.map(step => step.type)).toEqual(["final"])
    expect(outcome.trace).not.toBeNull()
    expect(outcome.trace!.steps.length).toBe(1)
  })

  it("executes a tool, records an observation and returns the final answer", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([
        {thought: "Je dois consulter l'outil.", toolCall: {name: "lookup", arguments: {query: "Paris"}}},
        {final: "Paris est la capitale."},
      ]),
    })
    await kernel.tools.register({
      name: "lookup",
      description: "Cherche une valeur",
      inputSchema: {
        type: "object",
        properties: {query: {type: "string"}},
        required: ["query"],
        additionalProperties: false,
      },
      handler: (input: {query: string}) => ({value: `${input.query}!`}),
    })
    await kernel.defineAgent(agentInput({tools: ["lookup"]}))
    const outcome = await kernel.run("assistant", {goal: "Capitale de la France ?"})
    expect(outcome.run.status).toBe("completed")
    expect(outcome.result).toBe("Paris est la capitale.")
    expect(outcome.steps.map(step => step.type)).toEqual(["thought", "tool", "observation", "final"])
    expect(outcome.run.toolCallCount).toBe(1)
    const invocation = await kernel.adapter.invocations.findOne({runId: outcome.run.id})
    expect(invocation?.status).toBe("completed")
  })

  it("suspends on a sensitive tool and resumes after approval", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([
        {toolCall: {name: "publish", arguments: {title: "Annonce"}}},
        {final: "Annonce publiée."},
      ]),
    })
    await kernel.tools.register({
      name: "publish",
      description: "Publie une annonce",
      sensitive: true,
      inputSchema: {type: "object", properties: {title: {type: "string"}}, required: ["title"]},
      handler: (input: {title: string}) => ({published: input.title}),
    })
    await kernel.defineAgent(agentInput({tools: ["publish"]}))

    const pending = await kernel.run("assistant", {goal: "Publie l'annonce"})
    expect(pending.run.status).toBe("awaiting_approval")
    expect(pending.approval?.status).toBe("pending")
    expect(pending.steps.at(-1)?.type).toBe("approval")
    expect(pending.trace?.status).toBe("awaiting_approval")

    const completed = await kernel.approve(pending.approval!.id, {
      decision: "approved",
      decidedBy: "reviewer",
    })
    expect(completed.run.status).toBe("completed")
    expect(completed.result).toBe("Annonce publiée.")
    expect(completed.steps.some(step => step.type === "tool")).toBe(true)
    expect(completed.steps.some(step => step.content.includes("Approbation accordée"))).toBe(true)
  })

  it("fails the run when an approval is denied", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([{toolCall: {name: "publish", arguments: {}}}]),
    })
    await kernel.tools.register({
      name: "publish",
      sensitive: true,
      inputSchema: {type: "object", properties: {}},
      handler: () => ({ok: true}),
    })
    await kernel.defineAgent(agentInput({tools: ["publish"]}))
    const pending = await kernel.run("assistant", {goal: "Publie"})
    const denied = await kernel.approve(pending.approval!.id, {decision: "denied", reason: "Non"})
    expect(denied.run.status).toBe("failed")
    expect(denied.run.errorCode).toBe("AGENT-5006_APPROVAL_DENIED")
  })

  it("stops before exceeding the step limit", async () => {
    const kernel = await makeKernel({planning: {strategy: "react", maxSteps: 2, maxToolCalls: 10, timeoutMs: 10_000}})
    await kernel.tools.register({
      name: "loop",
      inputSchema: {type: "object", properties: {}},
      handler: () => "encore",
    })
    await kernel.defineAgent(agentInput({tools: ["loop"]}))
    const model = new FakeAgentModel([
      {toolCall: {name: "loop", arguments: {}}},
      {toolCall: {name: "loop", arguments: {}}},
      {final: "jamais"},
    ])
    const outcome = await kernel.run("assistant", {goal: "Boucle", model})
    expect(outcome.run.status).toBe("failed")
    expect(outcome.run.errorCode).toBe("AGENT-4003_LOOP_LIMIT_EXCEEDED")
  })

  it("stops when the token budget is exhausted", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([
        {toolCall: {name: "lookup", arguments: {query: "x"}}, tokens: 50},
        {final: "trop tard"},
      ]),
    })
    await kernel.tools.register({
      name: "lookup",
      inputSchema: {type: "object", properties: {query: {type: "string"}}},
      handler: () => "ok",
    })
    await kernel.defineAgent(agentInput({tools: ["lookup"], budget: {maxTokens: 10}}))
    const outcome = await kernel.run("assistant", {goal: "Cherche"})
    expect(outcome.run.status).toBe("budget_exhausted")
    expect(outcome.run.errorCode).toBe("AGENT-4004_BUDGET_EXCEEDED")
  })

  it("makes runs idempotent and rejects conflicting payloads", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    const first = await kernel.run("assistant", {goal: "Bonjour", idempotencyKey: "key-1"})
    const second = await kernel.run("assistant", {goal: "Bonjour", idempotencyKey: "key-1"})
    expect(second.run.id).toBe(first.run.id)
    await expect(kernel.run("assistant", {goal: "Autre", idempotencyKey: "key-1"})).rejects.toMatchObject({
      code: "AGENT-4008_IDEMPOTENCY_CONFLICT",
    })
  })

  it("refuses tools outside the definition or the sandbox", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([{toolCall: {name: "delete", arguments: {}}}])
    })
    await kernel.tools.register({
      name: "delete",
      inputSchema: {type: "object", properties: {}},
      handler: () => true,
    })
    await kernel.defineAgent(agentInput({tools: []}))
    const outcome = await kernel.run("assistant", {goal: "Supprime"})
    expect(outcome.run.status).toBe("failed")
    expect(outcome.run.errorCode).toBe("AGENT-3007_TOOL_DENIED")
  })
})
