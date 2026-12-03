# `@raiton/agents` — agent runtime

> Deployable agent artifacts, tools, memory, planning, identity, approvals, traces and evaluations for Raiton.

**English** | [Français](./README.fr.md)

**Family**: AI & Agents  
**Wave**: Wave 1 — Agent-native  
**Priority**: P0  
**Status**: foundation implemented (`0.1.0`) — definitions, tools, memory, planning, identity, human-in-the-loop, sandbox, traces and evals  
**Target framework**: Raiton `6.20.0-beta.41` (`>=6.20.0-beta.41 <7.0.0`)

## Role

`@raiton/agents` turns Raiton primitives (MCP, artifacts, DI, CQRS, events, queues, debug) into an agent runtime. An agent is a versioned `*.agent.ts` artifact: it discovers tools, plans a bounded trajectory, uses memory, delegates, asks for human approval and exposes its own MCP tools. The module never replaces the `@raiton/ai` gateway, `@raiton/knowledge` RAG, or `@raiton/workflow` durable workflows.

## Quick start (offline, no key)

```bash
bun add @raiton/agents
bunx raiton agent init --preset local
bunx raiton agent doctor
bunx raiton agent run assistant "Dis bonjour"
bunx raiton agent eval assistant --dataset ./agents/evals/demo.json
```

`init` writes a versionable configuration, a Raiton plugin, a `main.console.ts`, a decorated sample agent, an evaluation dataset and an optional persistence plan. The bundled `FakeAgentModel` makes the golden path deterministic and network-free.

## Capabilities

| Capability | Status in `0.1.0` | Description |
|---|---|---|
| `foundation` | ✅ | Kernel, validated configuration, memory adapter, plugin, health and migrations. |
| `definitions` | ✅ | `*.agent.ts` artifacts, `@Agent`/`@Tool`/`@Memory`, immutable versions and harvester. |
| `tools` | ✅ | Tool registry, JSON-schema validation, scopes, permissions and audited invocations. |
| `memory` | ✅ | Conversation and long-term memory, tenant/principal isolation and retention. |
| `planning` | ✅ | Bounded ReAct loop: thought, tool, observation, decision, final answer. |
| `identity` | ✅ | Agent principal, owner, scopes, budget, tenant and status. |
| `human-in-the-loop` | ✅ | Suspension, approval request, expiration, decision and resume. |
| `sandbox` | ✅ | Tool denylist, scope limits, budgets, timeouts and kill switch. |
| `traces` | ✅ | Timestamped timeline, redaction, cost and structural comparison. |
| `evals` | ✅ | Scenario datasets, deterministic scores and a CI gate. |
| `handoff` | 🚧 | Multi-agent handoff contract. |
| `delegation` | 🚧 | On-behalf-of, consent and delegated scopes. |
| `mcp-client` | 🚧 | External MCP server consumption. |
| `mcp-server` | 🚧 | Expose agents as scoped MCP tools. |

Enabling a capability that is not implemented yet fails closed at startup with `AGENT-1004_CAPABILITY_NOT_IMPLEMENTED`.

## Define an agent

```ts
import {Agent, Tool} from "@raiton/agents"

@Agent({
  name: "support",
  description: "Répond aux demandes de support",
  instructions: "Réponds de façon concise. Consulte la commande avant de confirmer quoi que ce soit.",
  tools: ["lookup_order"],
  budget: {maxSteps: 6, maxToolCalls: 8, maxTokens: 20_000},
})
export class SupportAgent {
  @Tool({
    description: "Retrouve une commande",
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
```

## Run it

```ts
import {AgentRuntime, createAgentKernel, FakeAgentModel, MemoryAgentsAdapter} from "@raiton/agents"
import {SupportAgent} from "./agents/support.agent.ts"

const kernel = createAgentKernel({mode: "single"}, {
  adapter: new MemoryAgentsAdapter(),
  model: new FakeAgentModel([
    {toolCall: {name: "lookup_order", arguments: {orderId: "A-42"}}},
    {final: "Votre commande A-42 est expédiée."},
  ]),
})
AgentRuntime.use(kernel)

const {agents} = await kernel.defineArtifact({SupportAgent}, "support.agent.ts")
const outcome = await kernel.run(agents[0].name, {goal: "Où est ma commande A-42 ?"})
console.log(outcome.run.status, outcome.result)
```

In a Raiton application, mount `AgentsPlugin`. It configures `AgentRuntime` once, publishes lifecycle events, and never builds a second kernel inside a handler.

## Model integration

`@raiton/agents` is provider-agnostic. The runtime depends on the small `AgentModel` contract. To use `@raiton/ai`:

```ts
import {createAiAgentModel} from "@raiton/agents"

const model = createAiAgentModel({gateway: ai.gateway})
const kernel = createAgentKernel({capabilities: ["definitions", "tools", "planning"]}, {model})
```

The adapter imports nothing from `@raiton/ai`: the gateway shape is structural, so versions stay independent.

## Human approval

A tool marked `sensitive: true` (or listed in `approval.requiredFor`) suspends the run:

```ts
const pending = await kernel.run("support", {goal: "Rembourse la commande A-42"})
if (pending.run.status === "awaiting_approval") {
  await kernel.approve(pending.approval!.id, {decision: "approved", decidedBy: "reviewer"})
}
```

Denial, expiry and cancellation are audited. The run keeps its steps and trace at every suspension point.

## Surfaces

- **REST**: `/agents/health`, `/agents/definitions`, `/agents/runs`, `/agents/run`, `/agents/approvals`, `/agents/replay`, `/agents/eval`.
- **CQRS**: `agent.run`, `agent.approve`, `agent.cancel`, `agent.replay`, `agent.eval`, `agent.inspect`, `agent.trace`, `agent.list`, `agent.runs`, `agent.approvals`.
- **CLI**: `raiton agent init|doctor|capabilities|list|new|run|inspect|eval|generate|serve`.
- **Studio**: resources are generated from the same contracts (planned with the Studio module).
- **MCP**: `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel`, `agent.replay` (planned with `mcp-server`).

## Repository map

| Path | Purpose |
|---|---|
| `source/types.ts` | Capabilities, entities, model contract and adapter contract. |
| `source/config.ts` | Defaults, presets, resolution and fail-closed validation. |
| `source/kernel.ts` | `AgentKernel`, services, health and `AgentRuntime`. |
| `source/registry.ts` | Definitions, immutable versions and publishing. |
| `source/tools.ts` | Tool registration, authorization, schema validation and execution. |
| `source/runner.ts` | Bounded planning loop, approvals, budgets, replay. |
| `source/memory.ts`, `identity.ts`, `approvals.ts` | Memory, identity/sandbox and approval services. |
| `source/traces.ts`, `evals.ts` | Redacted traces and evaluation gate. |
| `source/decorators.ts` | `@Agent`, `@Tool`, `@Memory` and artifact harvesting. |
| `source/cqrs/`, `controllers/`, `http/` | One handler per action, shared by every surface. |
| `source/cli/`, `commands/` | Golden path and administration. |
| `source/persistence/` | Canonical entities, SQL plan and adapter skeleton. |
| `tests/` | Configuration, runtime, security, CLI and export tests. |
| `specs/001-agents-foundation/` | SpecKit specification and quality checklist. |

## Invariants

1. No secret, token or raw PII in errors, events, traces or snapshots.
2. Tenant and principal are resolved server-side, never from a request body.
3. Every run has explicit step, tool, token, cost and time limits.
4. Sensitive tools suspend the run; no implicit approval.
5. Tool execution is permissioned, schema-validated and audited.
6. A disabled capability mounts no route, command or tool.
7. Public contracts are versioned; breaking changes require a migration guide.
8. All surfaces delegate to the same service or CQRS handler.
9. Memory and traces are isolated per tenant and principal.
10. An unimplemented capability fails closed rather than degrading silently.

## Commands

```bash
bun test tests          # 34 tests
bun run typecheck       # tsc --noEmit
bun source/bin/index.ts agent capabilities --json
bun source/bin/index.ts agent init --dry-run --json
```

## Specifications

The foundation specification follows the SpecKit template and lives in [`specs/001-agents-foundation/spec.md`](./specs/001-agents-foundation/spec.md).

```bash
$speckit-clarify specs/001-agents-foundation/spec.md
$speckit-plan specs/001-agents-foundation/spec.md
$speckit-tasks specs/001-agents-foundation/spec.md
```

## Boundaries

- Models, prompts, embeddings and costs belong to `@raiton/ai`.
- Vector retrieval belongs to `@raiton/knowledge`.
- Durable sagas and long-running human tasks belong to `@raiton/workflow`.
- Secrets belong to `@raiton/vault`; retention and DSR belong to `@raiton/compliance`.
- Arbitrary code execution and browser automation are explicit, permissioned external tools.
