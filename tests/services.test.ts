import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {makeKernel, agentInput} from "./helpers.ts"
import {AgentError} from "../source/errors.ts"

describe("tool registry", () => {
  it("validates arguments and rejects unknown properties", async () => {
    const kernel = await makeKernel()
    const tool = await kernel.tools.register({
      name: "sum",
      inputSchema: {
        type: "object",
        properties: {a: {type: "number"}, b: {type: "number"}},
        required: ["a", "b"],
        additionalProperties: false,
      },
      handler: (input: {a: number; b: number}) => input.a + input.b,
    })
    const context = {
      runId: "run-1",
      agentId: "agent-1",
      agentName: "assistant",
      scopes: [],
    }
    await expect(kernel.tools.execute(tool, {a: 1, b: 2} as any, context)).resolves.toMatchObject({result: 3})
    await expect(kernel.tools.execute(tool, {a: 1} as any, context)).rejects.toBeInstanceOf(AgentError)
    await expect(kernel.tools.execute(tool, {a: 1, b: 2, c: 3} as any, context)).rejects.toMatchObject({
      code: "AGENT-3004_TOOL_INPUT_INVALID",
    })
  })

  it("requires scopes and denies sandboxed tools", async () => {
    const kernel = await makeKernel({sandbox: {allowedScopes: ["files:read"], deniedTools: [], maxConcurrency: 4}})
    const tool = await kernel.tools.register({
      name: "read_file",
      scopes: ["files:read"],
      inputSchema: {type: "object", properties: {}},
      handler: () => "contenu",
    })
    const agent = await kernel.defineAgent(agentInput({tools: ["read_file"]}))
    expect(kernel.tools.authorize(agent, tool).decision).toBe("denied")
    expect(kernel.tools.authorize(agent, tool, {scopes: ["files:read"]}).decision).toBe("allowed")
  })

  it("times out a slow tool", async () => {
    const kernel = await makeKernel()
    const tool = await kernel.tools.register({
      name: "slow",
      timeoutMs: 20,
      inputSchema: {type: "object", properties: {}},
      handler: async () => {
        await new Promise(resolve => setTimeout(resolve, 200))
        return "trop tard"
      },
    })
    await expect(kernel.tools.execute(tool, {}, {
      runId: "run",
      agentId: "agent",
      agentName: "assistant",
      scopes: [],
    })).rejects.toMatchObject({code: "AGENT-3006_TOOL_TIMEOUT"})
  })
})

describe("memory", () => {
  it("isolates memories by tenant and principal", async () => {
    const kernel = await makeKernel()
    const agent = await kernel.defineAgent(agentInput())
    await kernel.memory.remember({
      agentId: agent.id,
      key: "preference",
      content: "bleu",
      tenantId: "tenant-a",
      principalId: "alice",
    })
    expect(await kernel.memory.recall({agentId: agent.id, tenantId: "tenant-a", principalId: "alice"})).toHaveLength(1)
    expect(await kernel.memory.recall({agentId: agent.id, tenantId: "tenant-b", principalId: "alice"})).toHaveLength(0)
    expect(await kernel.memory.recall({agentId: agent.id, tenantId: "tenant-a", principalId: "bob"})).toHaveLength(0)
  })

  it("upserts a key and enforces the record limit", async () => {
    const kernel = await makeKernel({memory: {enabled: true, longTerm: false, maxRecords: 2, ttlDays: 1}})
    const agent = await kernel.defineAgent(agentInput())
    await kernel.memory.remember({agentId: agent.id, key: "a", content: 1})
    await kernel.memory.remember({agentId: agent.id, key: "a", content: 2})
    expect((await kernel.memory.recall({agentId: agent.id, key: "a"}))[0].content).toBe(2)
    await kernel.memory.remember({agentId: agent.id, key: "b", content: 3})
    await kernel.memory.remember({agentId: agent.id, key: "c", content: 4})
    expect((await kernel.memory.recall({agentId: agent.id, limit: 10})).length).toBe(2)
  })
})

describe("traces", () => {
  it("redacts secrets in tool results and arguments", async () => {
    const kernel = await makeKernel({}, {
      model: new (await import("../source/models.ts")).FakeAgentModel([
        {toolCall: {name: "secret_tool", arguments: {password: "hunter2"}}},
        {final: "fait"},
      ]),
    })
    await kernel.tools.register({
      name: "secret_tool",
      inputSchema: {type: "object", properties: {password: {type: "string"}}},
      handler: () => ({apiKey: "sk-super-secret", ok: true}),
    })
    await kernel.defineAgent(agentInput({tools: ["secret_tool"]}))
    const outcome = await kernel.run("assistant", {goal: "Test"})
    const serialized = JSON.stringify(outcome.trace)
    expect(serialized).not.toContain("hunter2")
    expect(serialized).not.toContain("sk-super-secret")
    expect(serialized).toContain("[masqué]")
  })
})

describe("evaluations", () => {
  it("scores deterministic scenarios and exposes a CI gate", async () => {
    const kernel = await makeKernel()
    await kernel.defineAgent(agentInput())
    const report = await kernel.evaluate("assistant", [
      {name: "bonjour", goal: "Dis bonjour", expected: "bonjour"},
      {name: "echec", goal: "Dis bonjour", expected: "introuvable"},
    ], {gate: false})
    expect(report.results).toHaveLength(2)
    expect(report.results[0].status).toBe("passed")
    expect(report.score).toBe(0.5)
    expect(() => kernel.evals.assertGate(report)).toThrow(AgentError)
  })
})
