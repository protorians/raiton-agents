# `@raiton/agents` — agent runtime

> Deployable agent artifacts, tools, memory, planning, identity, approvals, traces and evaluations for Raiton.

**English** | [Français](./README.fr.md)

This is the short English guide. The complete reference, architecture map and invariants live in [`README.md`](./README.md).

## Quick start

```bash
bun add @raiton/agents
bunx raiton agent init --preset local
bunx raiton agent doctor
bunx raiton agent run assistant "Say hello"
bunx raiton agent eval assistant --dataset ./agents/evals/demo.json
```

## Define and run an agent

```ts
import {Agent, Tool, AgentRuntime, createAgentKernel, FakeAgentModel, MemoryAgentsAdapter} from "@raiton/agents"

@Agent({
  name: "support",
  instructions: "Answer concisely and check the order before confirming.",
  tools: ["lookup_order"],
  budget: {maxSteps: 6, maxTokens: 20_000},
})
export class SupportAgent {
  @Tool({
    description: "Find an order",
    inputSchema: {
      type: "object",
      properties: {orderId: {type: "string"}},
      required: ["orderId"],
      additionalProperties: false,
    },
  })
  async lookup_order(input: {orderId: string}) {
    return {orderId: input.orderId, status: "shipped"}
  }
}

const kernel = createAgentKernel({mode: "single"}, {
  adapter: new MemoryAgentsAdapter(),
  model: new FakeAgentModel([
    {toolCall: {name: "lookup_order", arguments: {orderId: "A-42"}}},
    {final: "Order A-42 has shipped."},
  ]),
})
AgentRuntime.use(kernel)
await kernel.defineArtifact({SupportAgent}, "support.agent.ts")
const outcome = await kernel.run("support", {goal: "Where is order A-42?"})
```

## Implemented

`foundation`, `definitions`, `tools`, `memory`, `planning`, `identity`, `human-in-the-loop`, `sandbox`, `traces`, `evals`.

`handoff`, `delegation`, `mcp-client`, `mcp-server` are specified but fail closed until implemented.

## Commands

```bash
bun test tests
bun run typecheck
bun source/bin/index.ts agent capabilities --json
```

See [`llms.txt`](./llms.txt) for the agent-oriented summary and [`AGENTS.md`](./AGENTS.md) for contribution rules.
