import {AgentRuntime, createAgentKernel, MemoryAgentsAdapter} from "@raiton/agents"

const kernel = createAgentKernel({mode: "single"}, {adapter: new MemoryAgentsAdapter()})
AgentRuntime.use(kernel)
await kernel.defineAgent({
  name: "assistant",
  instructions: "Réponds de façon concise.",
})

const report = await kernel.evaluate("assistant", {
  scenarios: [
    {name: "salutation", goal: "Dis bonjour", expected: "bonjour"},
    {name: "refus", goal: "Dis bonjour", expected: "introuvable"},
  ],
}, {gate: false})

console.log(`score=${report.score.toFixed(2)} status=${report.status}`)
for (const result of report.results) {
  console.log(`- ${result.scenario}: ${result.status} (${result.score})`)
}
