import {AgentRuntime, createAgentKernel, MemoryAgentsAdapter} from "@raiton/agents"

const kernel = createAgentKernel({mode: "single"}, {adapter: new MemoryAgentsAdapter()})
AgentRuntime.use(kernel)

await kernel.defineAgent({
  name: "assistant",
  description: "Agent minimal",
  instructions: "Réponds de façon concise.",
  budget: {maxSteps: 3},
})

const outcome = await kernel.run("assistant", {goal: "Dis bonjour"})
console.log(`${outcome.run.status}: ${outcome.result}`)
console.log(`steps=${outcome.steps.length} tokens=${outcome.run.tokens} trace=${outcome.trace?.id}`)
