import {
  AgentRuntime,
  FakeAgentModel,
  MemoryAgentsAdapter,
  createAgentKernel,
} from "@raiton/agents"

const kernel = createAgentKernel({mode: "single"}, {
  adapter: new MemoryAgentsAdapter(),
  model: new FakeAgentModel([
    {toolCall: {name: "publish", arguments: {title: "Annonce"}}},
    {final: "Annonce publiée."},
  ]),
})
AgentRuntime.use(kernel)

await kernel.tools.register({
  name: "publish",
  description: "Publie une annonce",
  sensitive: true,
  inputSchema: {
    type: "object",
    properties: {title: {type: "string"}},
    required: ["title"],
    additionalProperties: false,
  },
  handler: (input: {title: string}) => ({published: input.title}),
})
await kernel.defineAgent({
  name: "publisher",
  instructions: "Publie uniquement après vérification.",
  tools: ["publish"],
})

const pending = await kernel.run("publisher", {goal: "Publie l'annonce"})
console.log(`suspendu: ${pending.run.status}, approbation=${pending.approval?.id}`)

const completed = await kernel.approve(pending.approval!.id, {
  decision: "approved",
  decidedBy: "reviewer",
})
console.log(`repris: ${completed.run.status}: ${completed.result}`)
