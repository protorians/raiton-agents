import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {AgentsCliService} from "../source/cli/service.ts"

const created: string[] = []

function workspace(): string {
  const directory = fs.mkdtempSync(path.join(process.cwd(), ".tmp-agents-cli-"))
  created.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of created.splice(0)) fs.rmSync(directory, {recursive: true, force: true})
})

describe("agents CLI", () => {
  it("initializes a versionable project and runs the golden path offline", async () => {
    const directory = workspace()
    const service = new AgentsCliService(directory)

    const init = await service.init({yes: true})
    expect(init.code).toBe(0)
    expect(fs.existsSync(path.join(directory, "raiton-agents.config.json"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "main.console.ts"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "agents", "assistant.agent.ts"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "agents", "evals", "demo.json"))).toBe(true)

    const doctor = await service.doctor()
    expect(doctor.code).toBe(0)

    const run = await service.run({agent: "assistant", goal: "Dis bonjour"})
    expect(run.code).toBe(0)
    expect((run.data as any).status).toBe("completed")
    expect(String((run.data as any).result).toLowerCase()).toContain("bonjour")

    const evaluation = await service.eval({agent: "assistant", dataset: "agents/evals/demo.json"})
    expect(evaluation.code).toBe(0)
    expect((evaluation.data as any).status).toBe("passed")
  }, 20_000)

  it("generates an agent artifact and a persistence plan without overwriting", async () => {
    const directory = workspace()
    const service = new AgentsCliService(directory)

    const createdAgent = await service.new({name: "reviewer", tools: "lint,fetch", steps: 3})
    expect(createdAgent.code).toBe(0)
    expect(fs.existsSync(path.join(directory, "agents", "reviewer.agent.ts"))).toBe(true)
    const content = fs.readFileSync(path.join(directory, "agents", "reviewer.agent.ts"), "utf-8")
    expect(content).toContain("class ReviewerAgent")
    expect(content).toContain("@Tool")

    expect((await service.new({name: "reviewer"})).code).toBe(3)
    expect((await service.new({name: "reviewer", force: true})).code).toBe(0)

    const plan = await service.generate({orm: "drizzle", dialect: "sqlite", out: "db/agents", dryRun: true})
    expect(plan.code).toBe(0)
    expect((plan.data as any).files).toContain(path.join("db/agents", "schema.sql"))

    const realPlan = await service.generate({orm: "drizzle", dialect: "sqlite", out: "db/agents"})
    expect(realPlan.code).toBe(0)
    expect(fs.existsSync(path.join(directory, "db/agents/schema.sql"))).toBe(true)
    expect(fs.readFileSync(path.join(directory, "db/agents/schema.sql"), "utf-8")).toContain("CREATE TABLE IF NOT EXISTS")
  }, 20_000)

  it("serves an MCP manifest when the server capability is enabled", async () => {
    const directory = workspace()
    fs.writeFileSync(path.join(directory, "raiton-agents.config.json"), JSON.stringify({
      mcp: {server: {enabled: true, scopes: ["agents:run", "agents:read"]}},
    }), "utf-8")
    const service = new AgentsCliService(directory)
    const serve = await service.serve()
    expect(serve.code).toBe(0)
    expect((serve.data as any).tools.map((tool: any) => tool.name)).toContain("agent.run")
  })
})
