import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {Agent, Memory, Tool, harvestAgentModule} from "../source/decorators.ts"
import {FakeAgentModel} from "../source/models.ts"
import {makeKernel} from "./helpers.ts"

@Agent({
  name: "weather",
  description: "Agent météo",
  instructions: "Tu consultes la météo avant de répondre.",
  tools: ["forecast"],
})
@Memory({scope: "conversation"})
class WeatherAgent {
  @Tool({
    description: "Prévision météo",
    inputSchema: {
      type: "object",
      properties: {city: {type: "string"}},
      required: ["city"],
      additionalProperties: false,
    },
  })
  async forecast(input: {city: string}) {
    return {city: input.city, weather: "ensoleillé"}
  }
}

describe("decorated artifacts", () => {
  it("harvests one agent and its decorated tools", () => {
    const harvested = harvestAgentModule({WeatherAgent}, "weather.agent.ts")
    expect(harvested).toHaveLength(1)
    expect(harvested[0].definition.name).toBe("weather")
    expect(harvested[0].tools).toHaveLength(1)
    expect(harvested[0].tools[0].name).toBe("forecast")
    expect(typeof harvested[0].tools[0].handler).toBe("function")
  })

  it("defines the harvested artifact and runs its tool", async () => {
    const kernel = await makeKernel({}, {
      model: new FakeAgentModel([
        {toolCall: {name: "forecast", arguments: {city: "Paris"}}},
        {final: "Il fait beau à Paris."},
      ]),
    })
    const {agents} = await kernel.defineArtifact({WeatherAgent}, "weather.agent.ts")
    expect(agents[0].name).toBe("weather")
    expect(agents[0].tools).toEqual(["forecast"])
    expect((await kernel.tools.get("forecast")).description).toBe("Prévision météo")

    const outcome = await kernel.run("weather", {goal: "Météo à Paris ?"})
    expect(outcome.run.status).toBe("completed")
    expect(outcome.result).toBe("Il fait beau à Paris.")
    expect(JSON.stringify(outcome.steps)).toContain("ensoleillé")
  })

  it("rejects a decorated tool that is not a function", () => {
    @Agent({name: "broken", instructions: "Cassé"})
    class BrokenAgent {
      @Tool({description: "Méthode supprimée"})
      broken() {
        return "nope"
      }
    }
    ;(BrokenAgent.prototype as any).broken = undefined
    expect(() => harvestAgentModule({BrokenAgent}, "broken.agent.ts")).toThrow()
  })
})
