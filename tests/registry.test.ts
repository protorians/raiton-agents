import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {makeKernel, agentInput} from "./helpers.ts"
import {AgentError} from "../source/errors.ts"

describe("agent registry", () => {
  it("defines, versions and publishes an immutable snapshot", async () => {
    const kernel = await makeKernel()
    const first = await kernel.defineAgent(agentInput())
    expect(first.version).toBe(1)
    expect(first.status).toBe("draft")

    const second = await kernel.defineAgent(agentInput({instructions: "Réponds avec précision."}))
    expect(second.id).toBe(first.id)
    expect(second.version).toBe(2)
    expect((await kernel.registry.history("assistant")).length).toBe(2)

    const published = await kernel.registry.publish("assistant", "tester")
    expect(published.status).toBe("active")
    const versions = await kernel.registry.history("assistant")
    expect(versions.at(-1)?.publishedBy).toBe("tester")
    expect(versions.at(-1)?.snapshot.instructions).toBe("Réponds avec précision.")
  })

  it("validates names and required instructions", async () => {
    const kernel = await makeKernel()
    await expect(kernel.defineAgent(agentInput({name: "Bad Name"}))).rejects.toBeInstanceOf(AgentError)
    await expect(kernel.defineAgent(agentInput({instructions: ""}))).rejects.toBeInstanceOf(AgentError)
  })

  it("resolves an agent by id or name", async () => {
    const kernel = await makeKernel()
    const definition = await kernel.defineAgent(agentInput())
    expect((await kernel.registry.get(definition.id)).name).toBe("assistant")
    expect((await kernel.registry.get("assistant")).id).toBe(definition.id)
  })

  it("refuses to run a retired agent", async () => {
    const kernel = await makeKernel()
    const definition = await kernel.defineAgent(agentInput())
    await kernel.registry.retire(definition.id)
    await expect(kernel.run("assistant", {goal: "Bonjour"})).rejects.toMatchObject({
      code: "AGENT-2005_AGENT_RETIRED",
    })
  })
})
