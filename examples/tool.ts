import {
  Agent,
  AgentRuntime,
  FakeAgentModel,
  MemoryAgentsAdapter,
  Tool,
  createAgentKernel,
} from "@raiton/agents"

@Agent({
  name: "weather",
  description: "Agent météo",
  instructions: "Consulte la météo avant de répondre.",
  tools: ["forecast"],
})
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

const kernel = createAgentKernel({mode: "single"}, {
  adapter: new MemoryAgentsAdapter(),
  model: new FakeAgentModel([
    {thought: "Je consulte la météo.", toolCall: {name: "forecast", arguments: {city: "Paris"}}},
    {final: "Il fait beau à Paris."},
  ]),
})
AgentRuntime.use(kernel)
await kernel.defineArtifact({WeatherAgent}, "weather.agent.ts")

const outcome = await kernel.run("weather", {goal: "Météo à Paris ?"})
console.log(`${outcome.run.status}: ${outcome.result}`)
console.log(outcome.steps.map(step => `${step.index}. ${step.type} — ${step.content}`).join("\n"))
