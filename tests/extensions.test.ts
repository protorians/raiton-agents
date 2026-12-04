import "reflect-metadata"
import {Database} from "bun:sqlite"
import {afterEach, beforeEach, describe, expect, it} from "bun:test"
import {agentInput, makeKernel} from "./helpers.ts"
import {DEFAULT_AGENTS_CONFIG} from "../source/config.ts"
import {FakeAgentModel} from "../source/models.ts"
import {MemoryMcpTransport} from "../source/mcp-client.ts"
import {SqlAgentsAdapter, type SqlDriver} from "../source/adapters/sql.ts"
import {generateSql} from "../source/persistence/generator.ts"
import type {McpToolDescriptor} from "../source/types.ts"

function lookupTool(): McpToolDescriptor {
  return {
    name: "lookup",
    description: "Retourne une valeur",
    inputSchema: {
      type: "object",
      properties: {query: {type: "string"}},
      required: ["query"],
      additionalProperties: false,
    },
    version: "1",
  }
}

function mcpTransport(options: {tools?: McpToolDescriptor[]; output?: unknown} = {}) {
  return new MemoryMcpTransport({
    catalog: {
      tools: options.tools ?? [lookupTool()],
      call: (_tool, _args) => options.output ?? {answer: "42"},
    },
  })
}

describe("handoff", () => {
  it("links a child run to its parent, records a handoff step and transfers budget", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([{final: "plan terminé", tokens: 5}, {final: "recherche terminée", tokens: 7}]),
    })
    await kernel.defineAgent(agentInput({name: "planner", budget: {maxTokens: 100}}))
    const researcher = await kernel.defineAgent(agentInput({name: "researcher", budget: {maxTokens: 50, maxCost: 10}}))

    const parent = await kernel.run("planner", {goal: "Prépare le dossier"})
    expect(parent.run.status).toBe("completed")

    const {handoff, child, failureOwner} = await kernel.handoff(parent.run.id, {
      target: "researcher",
      goal: "Vérifie les sources",
      budgetMode: "transfer",
    })

    expect(handoff.parentRunId).toBe(parent.run.id)
    expect(handoff.childRunId).toBe(child.run.id)
    expect(handoff.depth).toBe(1)
    expect(handoff.budgetMode).toBe("transfer")
    expect(handoff.budget.maxTokens).toBe(50)
    expect(failureOwner).toBe("parent")
    expect(child.run.parentRunId).toBe(parent.run.id)
    expect(child.run.rootRunId).toBe(parent.run.id)
    expect(child.run.handoffDepth).toBe(1)
    expect(child.run.ancestry).toContain(researcher.id)

    const parentSteps = await kernel.adapter.steps.findMany({runId: parent.run.id}, {orderBy: "index"})
    const handoffStep = parentSteps.find(step => step.type === "handoff")
    expect(handoffStep).toBeDefined()
    expect(handoffStep!.toolResult).toEqual({childRunId: child.run.id})

    const storedParent = await kernel.adapter.runs.findById(parent.run.id)
    expect(storedParent!.handoffTokens).toBe(7)
  })

  it("transfers the parent run's effective budget, not the agent default", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([{final: "parent", tokens: 4}, {final: "child", tokens: 2}]),
    })
    await kernel.defineAgent(agentInput({name: "planner", budget: {maxTokens: 1_000}}))
    await kernel.defineAgent(agentInput({name: "researcher", budget: {maxTokens: 1_000}}))

    const parent = await kernel.run("planner", {
      goal: "Prépare",
      budget: {maxTokens: 10},
    })
    const {handoff, child} = await kernel.handoff(parent.run.id, {
      target: "researcher",
      budgetMode: "transfer",
    })

    expect(handoff.budget.maxTokens).toBe(6)
    expect(child.run.status).toBe("completed")
    expect(child.run.tokens).toBe(2)
  })

  it("rejects a depth overflow with a stable code", async () => {
    const kernel = await makeKernel({handoff: {...DEFAULT_AGENTS_CONFIG.handoff, maxDepth: 1}}, {
      model: new FakeAgentModel([
        {final: "a", tokens: 1},
        {final: "b", tokens: 1},
      ]),
    })
    await kernel.defineAgent(agentInput({name: "alpha"}))
    await kernel.defineAgent(agentInput({name: "beta"}))
    await kernel.defineAgent(agentInput({name: "gamma"}))

    const parent = await kernel.run("alpha", {goal: "go"})
    const {child} = await kernel.handoff(parent.run.id, {target: "beta", budgetMode: "share"})

    await expect(kernel.handoff(child.run.id, {target: "gamma", budgetMode: "share"}))
      .rejects.toMatchObject({code: "AGENT-4021_HANDOFF_DEPTH_EXCEEDED"})
  })

  it("rejects a cycle with a stable code", async () => {
    const kernel = await makeKernel({handoff: {...DEFAULT_AGENTS_CONFIG.handoff, maxDepth: 3}}, {
      model: new FakeAgentModel([{final: "a", tokens: 1}, {final: "b", tokens: 1}]),
    })
    await kernel.defineAgent(agentInput({name: "alpha"}))
    await kernel.defineAgent(agentInput({name: "beta"}))

    const parent = await kernel.run("alpha", {goal: "go"})
    const {child} = await kernel.handoff(parent.run.id, {target: "beta", budgetMode: "share"})

    await expect(kernel.handoff(child.run.id, {target: "alpha", budgetMode: "share"}))
      .rejects.toMatchObject({code: "AGENT-4022_HANDOFF_CYCLE_DETECTED"})
  })

  it("enforces the configured target allowlist", async () => {
    const kernel = await makeKernel({handoff: {...DEFAULT_AGENTS_CONFIG.handoff, allowedTargets: ["beta"]}}, {
      model: new FakeAgentModel([{final: "a"}, {final: "b"}]),
    })
    await kernel.defineAgent(agentInput({name: "alpha"}))
    await kernel.defineAgent(agentInput({name: "gamma"}))
    const parent = await kernel.run("alpha", {goal: "go"})

    await expect(kernel.handoff(parent.run.id, {target: "gamma"}))
      .rejects.toMatchObject({code: "AGENT-4009_HANDOFF_INVALID"})
  })
})

describe("delegation", () => {
  it("issues, verifies and consumes a single-use token without persisting the secret", async () => {
    const kernel = await makeKernel()
    const issued = await kernel.delegate({
      subjectId: "alice",
      subjectScopes: ["tools:read", "agents:run"],
      scopes: ["tools:read"],
      ttlSeconds: 300,
    })

    expect(issued.claims.sub).toBe("alice")
    expect(issued.claims.aud).toBe("raiton-agents")
    expect(issued.claims.scope).toEqual(["tools:read"])
    expect(issued.record.tokenHash).not.toBe(issued.token)
    expect(issued.record.tokenHash).toHaveLength(64)

    const verified = await kernel.delegation.verify(issued.token, {requiredScopes: ["tools:read"]})
    expect(verified.claims.jti).toBe(issued.claims.jti)

    const consumed = await kernel.delegation.consume(issued.token)
    expect(consumed.record.status).toBe("consumed")
    await expect(kernel.delegation.verify(issued.token))
      .rejects.toMatchObject({code: "AGENT-4026_DELEGATION_REPLAY"})
  })

  it("rejects scope escalation, wrong audience and tenant mismatch", async () => {
    const kernel = await makeKernel({mode: "multi"}, {resolveContext: () => ({tenantId: "tenant-a"})})

    await expect(kernel.delegation.issue({
      subjectId: "alice",
      subjectScopes: ["tools:read"],
      scopes: ["tools:write"],
    })).rejects.toMatchObject({code: "AGENT-1009_SCOPE_ESCALATION_BLOCKED"})

    const issued = await kernel.delegate({subjectId: "alice", scopes: [], tenantId: "tenant-a"})
    await expect(kernel.delegation.verify(issued.token, {audience: "other"}))
      .rejects.toMatchObject({code: "AGENT-4025_DELEGATION_AUDIENCE_MISMATCH"})
    await expect(kernel.delegation.verify(issued.token, {tenantId: "tenant-b"}))
      .rejects.toMatchObject({code: "AGENT-4023_DELEGATION_TOKEN_INVALID"})
  })

  it("expires and revokes tokens", async () => {
    let now = Date.parse("2026-01-01T00:00:00.000Z")
    const kernel = await makeKernel({}, {now: () => now})
    const issued = await kernel.delegate({subjectId: "alice", scopes: [], ttlSeconds: 30})

    now += 31_000
    await expect(kernel.delegation.verify(issued.token))
      .rejects.toMatchObject({code: "AGENT-4024_DELEGATION_TOKEN_EXPIRED"})

    const second = await kernel.delegate({subjectId: "bob", scopes: []})
    await kernel.revokeDelegation(second.claims.jti)
    await expect(kernel.delegation.verify(second.token))
      .rejects.toMatchObject({code: "AGENT-4023_DELEGATION_TOKEN_INVALID"})
  })
})

describe("MCP client", () => {
  it("requires trust registration, allowlists the tool and pins the schema", async () => {
    const transport = mcpTransport()
    const kernel = await makeKernel({}, {mcpTransports: [transport]})

    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}))
      .rejects.toMatchObject({code: "AGENT-4027_MCP_SERVER_NOT_TRUSTED"})

    await kernel.trustMcpServer({name: "catalog", transport: "memory", allowedTools: ["other"]})
    expect(await kernel.discoverMcpServer("catalog")).toHaveLength(0)
    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}))
      .rejects.toMatchObject({code: "AGENT-4028_MCP_TOOL_NOT_ALLOWED"})
  })

  it("discovers, invokes and detects schema drift", async () => {
    const tools = [lookupTool()]
    const transport = mcpTransport({tools})
    const kernel = await makeKernel({}, {mcpTransports: [transport]})
    await kernel.trustMcpServer({name: "catalog", transport: "memory", allowedTools: ["lookup"]})

    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}))
      .rejects.toMatchObject({code: "AGENT-4029_MCP_SCHEMA_DRIFT"})

    const discovered = await kernel.discoverMcpServer("catalog")
    expect(discovered).toHaveLength(1)
    expect(discovered[0].toolName).toBe("lookup")
    expect(await kernel.mcpClient.invoke("catalog", "lookup", {query: "x"})).toEqual({answer: "42"})

    tools[0] = {
      ...tools[0],
      inputSchema: {
        type: "object",
        properties: {query: {type: "string"}, limit: {type: "number"}},
        required: ["query", "limit"],
        additionalProperties: false,
      },
    }
    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}))
      .rejects.toMatchObject({code: "AGENT-4029_MCP_SCHEMA_DRIFT"})
  })

  it("enforces scopes, quotas and output schemas", async () => {
    const transport = mcpTransport({
      tools: [{...lookupTool(), outputSchema: {type: "string"}}],
      output: 42,
    })
    const kernel = await makeKernel({}, {mcpTransports: [transport]})
    await kernel.trustMcpServer({
      name: "catalog",
      transport: "memory",
      allowedTools: ["lookup"],
      scopes: ["mcp:read"],
      quotaPerMinute: 1,
    })
    await kernel.discoverMcpServer("catalog")

    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}))
      .rejects.toMatchObject({code: "AGENT-3003_TOOL_SCOPE_MISSING"})
    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}, {scopes: ["mcp:read"]}))
      .rejects.toMatchObject({code: "AGENT-4017_TOOL_OUTPUT_INVALID"})
    await expect(kernel.mcpClient.invoke("catalog", "lookup", {query: "x"}, {scopes: ["mcp:read"]}))
      .rejects.toMatchObject({code: "AGENT-4030_MCP_QUOTA_EXCEEDED"})
  })

  it("registers discovered tools and runs them through an agent", async () => {
    const kernel = await makeKernel({}, {
      mcpTransports: [mcpTransport({output: {answer: "42"}})],
      model: new FakeAgentModel([
        {toolCall: {name: "catalog.lookup", arguments: {query: "x"}}},
        {final: "La réponse est 42"},
      ]),
    })
    await kernel.trustMcpServer({name: "catalog", transport: "memory", allowedTools: ["lookup"]})
    expect(await kernel.registerMcpTools("catalog")).toBe(1)
    await kernel.defineAgent(agentInput({name: "reader", tools: ["catalog.lookup"]}))

    const outcome = await kernel.run("reader", {goal: "Cherche"})
    expect(outcome.run.status).toBe("completed")
    expect(outcome.result).toBe("La réponse est 42")
    const observation = outcome.steps.find(step => step.type === "observation")
    expect(observation!.toolResult).toEqual({answer: "42"})
  })

  it("refuses an unallowlisted transport", async () => {
    const kernel = await makeKernel({
      mcp: {
        ...DEFAULT_AGENTS_CONFIG.mcp,
        client: {...DEFAULT_AGENTS_CONFIG.mcp.client, allowedTransports: ["memory"]},
      },
    })
    await expect(kernel.trustMcpServer({name: "remote", transport: "http", allowedTools: ["lookup"]}))
      .rejects.toMatchObject({code: "AGENT-4031_MCP_TRANSPORT_DENIED"})
  })
})

describe("MCP server", () => {
  it("exposes its manifest and dispatches scoped agent actions", async () => {
    const kernel = await makeKernel({
      mcp: {
        ...DEFAULT_AGENTS_CONFIG.mcp,
        server: {...DEFAULT_AGENTS_CONFIG.mcp.server, enabled: true},
      },
    }, {
      model: new FakeAgentModel([{final: "bonjour"}]),
    })
    await kernel.defineAgent(agentInput())

    const manifest = kernel.mcpServer.manifest()
    expect(manifest.name).toBe("raiton-agents")
    expect(manifest.tools.map(tool => tool.name)).toEqual([
      "agent.run",
      "agent.inspect",
      "agent.list",
      "agent.approve",
      "agent.cancel",
      "agent.replay",
    ])

    const listed = await kernel.mcpCall("agent.list", {}, {scopes: ["agents:read"]})
    expect(Array.isArray(listed)).toBe(true)

    const run = await kernel.mcpCall("agent.run", {agent: "assistant", goal: "Bonjour"}, {
      scopes: ["agents:run"],
      principalId: "alice",
    }) as any
    expect(run.run.status).toBe("completed")

    const inspected = await kernel.mcpCall("agent.inspect", {runId: run.run.id}, {scopes: ["agents:read"]}) as any
    expect(inspected.run.id).toBe(run.run.id)
  })

  it("rejects missing scopes and client elevation", async () => {
    const kernel = await makeKernel({
      mcp: {
        ...DEFAULT_AGENTS_CONFIG.mcp,
        server: {...DEFAULT_AGENTS_CONFIG.mcp.server, enabled: true},
      },
    })

    await expect(kernel.mcpCall("agent.list", {}))
      .rejects.toMatchObject({code: "AGENT-3003_TOOL_SCOPE_MISSING"})
    await expect(kernel.mcpCall("agent.list", {tenantId: "tenant-b"}, {scopes: ["agents:read"]}))
      .rejects.toMatchObject({code: "AGENT-1009_SCOPE_ESCALATION_BLOCKED"})
  })

  it("applies the MCP server rate limit", async () => {
    const kernel = await makeKernel({
      mcp: {
        ...DEFAULT_AGENTS_CONFIG.mcp,
        server: {...DEFAULT_AGENTS_CONFIG.mcp.server, enabled: true, rateLimitPerMinute: 1},
      },
    })

    await kernel.mcpCall("agent.list", {}, {scopes: ["agents:read"]})
    await expect(kernel.mcpCall("agent.list", {}, {scopes: ["agents:read"]}))
      .rejects.toMatchObject({code: "AGENT-4020_RATE_LIMITED"})
  })

  it("stays closed when mcp-server is disabled", async () => {
    const kernel = await makeKernel()
    await expect(kernel.mcpCall("agent.list", {}, {scopes: ["agents:read"]}))
      .rejects.toMatchObject({code: "AGENT-1003_CAPABILITY_DEPENDENCY_MISSING"})
  })
})

describe("strict replay", () => {
  it("restores model and tool responses with zero differences and no external call", async () => {
    let toolCalls = 0
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([
        {
          thought: "Je dois consulter le registre.",
          toolCall: {name: "lookup", arguments: {query: "x"}},
          tokens: 3,
          cost: 0.1,
        },
        {final: "Trouvé", tokens: 2, cost: 0.2},
      ]),
    })
    await kernel.tools.register({
      name: "lookup",
      inputSchema: {
        type: "object",
        properties: {query: {type: "string"}},
        required: ["query"],
        additionalProperties: false,
      },
      handler: () => {
        toolCalls += 1
        return {answer: "42"}
      },
    })
    await kernel.defineAgent(agentInput({tools: ["lookup"]}))

    const original = await kernel.run("assistant", {goal: "Cherche"})
    expect(original.run.status).toBe("completed")
    expect(toolCalls).toBe(1)

    const replay = await kernel.replay(original.run.id, {mode: "strict"})
    expect(replay.mode).toBe("strict")
    expect(replay.differences).toEqual([])
    expect(replay.replay.manifest).toEqual([])
    expect(replay.replay.status).toBe("matched")
    expect(toolCalls).toBe(1)
    expect(replay.replayed.steps.map(step => step.type)).toEqual(original.steps.map(step => step.type))
  })

  it("documents non-determinism in live mode", async () => {
    const kernel = await makeKernel({}, {model: new FakeAgentModel([{final: "ok"}])})
    await kernel.defineAgent(agentInput())
    const original = await kernel.run("assistant", {goal: "Bonjour"})

    const replay = await kernel.replay(original.run.id, {
      mode: "live",
      model: new FakeAgentModel([{final: "ok"}]),
    })
    expect(replay.mode).toBe("live")
    expect(replay.manifest).toEqual(["clock", "random", "network", "model", "tool"])
  })
})

describe("SQL reference adapter", () => {
  let db: Database
  let adapter: SqlAgentsAdapter

  beforeEach(() => {
    db = new Database(":memory:")
    db.exec(generateSql("sqlite"))
    const driver: SqlDriver = {
      async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
        return db.query(sql).all(...(params as any[])) as T[]
      },
      async execute(sql: string, params: unknown[] = []): Promise<number> {
        return db.query(sql).run(...(params as any[])).changes
      },
      async transaction<T>(fn: (driver: SqlDriver) => Promise<T>): Promise<T> {
        db.exec("BEGIN")
        try {
          const result = await fn(driver)
          db.exec("COMMIT")
          return result
        } catch (error) {
          db.exec("ROLLBACK")
          throw error
        }
      },
    }
    adapter = new SqlAgentsAdapter(driver, {dialect: "sqlite"})
  })

  afterEach(() => {
    db.close()
  })

  it("exposes every canonical repository", () => {
    expect(adapter.capabilities).toContain("mcp-server")
    for (const repository of [
      adapter.agents, adapter.versions, adapter.runs, adapter.steps, adapter.tools,
      adapter.invocations, adapter.memories, adapter.approvals, adapter.identities,
      adapter.traces, adapter.replays, adapter.evals, adapter.handoffs,
      adapter.delegations, adapter.mcpServers, adapter.mcpTools,
    ]) {
      expect(repository).toBeDefined()
    }
  })

  it("round-trips JSON, booleans and timestamps", async () => {
    const created = await adapter.tools.create({
      name: "lookup",
      description: "Cherche",
      inputSchema: {type: "object", properties: {}},
      scopes: ["tools:read"],
      sensitive: false,
      source: "code",
      enabled: true,
      estimatedTokens: 4,
    })
    expect(created.id).toBeTruthy()
    expect(created.inputSchema).toEqual({type: "object", properties: {}})
    expect(created.scopes).toEqual(["tools:read"])
    expect(created.enabled).toBe(true)

    const found = await adapter.tools.findOne({name: "lookup"})
    expect(found!.id).toBe(created.id)
    expect(await adapter.tools.count({enabled: true})).toBe(1)
  })

  it("supports compare-and-swap and deletion", async () => {
    const run = await adapter.runs.create({
      agentId: "a",
      agentName: "assistant",
      agentVersion: 1,
      goal: "go",
      input: {},
      status: "queued",
      tokens: 0,
      cost: 0,
      currency: "USD",
      stepCount: 0,
      toolCallCount: 0,
      traceId: "",
      revision: 0,
      startedAt: new Date().toISOString(),
    } as any)

    const first = await adapter.runs.compareAndSwap!(run.id, 0, {status: "running"} as any)
    expect(first!.status).toBe("running")
    expect(first!.revision).toBe(1)
    expect(await adapter.runs.compareAndSwap!(run.id, 0, {status: "completed"} as any)).toBeNull()

    expect(await adapter.runs.delete(run.id)).toBe(true)
    expect(await adapter.runs.findById(run.id)).toBeNull()
  })
})
