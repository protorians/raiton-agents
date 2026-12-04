import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import * as Agents from "../source/index.ts"
import {QUEUE_PROCESSOR_METADATA} from "raiton/queues"

describe("public package surface", () => {
  it("exports the kernel, runtime, registry, tools and surfaces", () => {
    expect(Agents.createAgentKernel).toBeDefined()
    expect(Agents.AgentRuntime).toBeDefined()
    expect(Agents.AgentsPlugin).toBeDefined()
    expect(Agents.MemoryAgentsAdapter).toBeDefined()
    expect(Agents.AgentRegistry).toBeDefined()
    expect(Agents.ToolRegistry).toBeDefined()
    expect(Agents.AgentRunner).toBeDefined()
    expect(Agents.FakeAgentModel).toBeDefined()
    expect(Agents.Agent).toBeDefined()
    expect(Agents.Tool).toBeDefined()
    expect(Agents.AgentError).toBeDefined()
    expect(Agents.AgentsController).toBeDefined()
    expect(Agents.AgentCommand).toBeDefined()
    expect(Agents.HandoffService).toBeDefined()
    expect(Agents.DelegationService).toBeDefined()
    expect(Agents.McpClientService).toBeDefined()
    expect(Agents.McpServerService).toBeDefined()
    expect(Agents.MemoryMcpTransport).toBeDefined()
    expect(Agents.SqlAgentsAdapter).toBeDefined()
    expect(Agents.StrictReplayModel).toBeDefined()
    expect(Agents.ObservabilityService).toBeDefined()
    expect(Agents.AuditService).toBeDefined()
    expect(Agents.GovernanceService).toBeDefined()
    expect(Agents.QuotaService).toBeDefined()
    expect(Agents.OutboxService).toBeDefined()
    expect(Agents.buildStudioResources).toBeDefined()
    expect(Agents.AgentsQueryResolver).toBeDefined()
    expect(Agents.contractSnapshot).toBeDefined()
    expect(Agents.signAttestation).toBeDefined()
    expect(Agents.evaluateReadiness).toBeDefined()
    expect(Agents.DECISION_CATALOG.length).toBe(15)
  })

  it("exposes stable contracts and persistence plans", () => {
    expect(Agents.RunAgentCommand).toBeDefined()
    expect(Agents.RunBody).toBeDefined()
    expect(Agents.CANONICAL_ENTITIES.length).toBeGreaterThan(8)
    const plan = Agents.buildPlan({orm: "generic", dialect: "postgres"})
    expect(plan.files["schema.sql"]).toContain("CREATE TABLE IF NOT EXISTS")
    expect(plan.files["adapter.ts"]).toContain("createAgentsAdapter")
  })

  it("does not import queue decorators from another module", () => {
    expect(QUEUE_PROCESSOR_METADATA).toBeDefined()
  })
})
