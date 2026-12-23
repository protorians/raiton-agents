# `@raiton/agents` — agent runtime

> Deployable agent artifacts, tools, memory, planning, identity, approvals, traces and evaluations for Raiton.

**English** | [Français](./README.fr.md)

**Family**: AI & Agents  
**Target framework**: Raiton `6.23.2-beta.51` (`>=6.23.2-beta.51 <7.0.0`)  
**Contract**: `2.0.0` — see the [2.0 migration guide](./docs/migration-2.0.md)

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

| Capability | Status in `0.4.0` | Description |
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
| `handoff` | ✅ | Bounded multi-agent handoff, cycle detection, explicit budget transfer and parent/child trace link. |
| `delegation` | ✅ | On-behalf-of token exchange, audience, reduced scopes, expiry and replay protection. |
| `mcp-client` | ✅ | Trusted external MCP servers, allowlisted transports/tools, quotas, schema pinning and drift blocking. |
| `mcp-server` | ✅ | Expose `agent.run`, `inspect`, `list`, `approve`, `cancel` and `replay` as scoped MCP tools. |

Every capability requires an explicit implementation and adapter support. An incomplete or unknown
capability fails closed at startup with a stable code and an actionable remediation.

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
Approval decisions are bound to the tool name, version, schema hash, argument hash and tenant; a change
invalidates the request (`AGENT-4014_APPROVAL_BINDING_MISMATCH`).

## Multi-agent handoff

```ts
const parent = await kernel.run("planner", {goal: "Prépare le dossier"})
const {handoff, child} = await kernel.handoff(parent.run.id, {
  target: "researcher",
  goal: "Vérifie les sources",
  budgetMode: "transfer",
})
```

Depth is bounded by `handoff.maxDepth`, cycles are rejected, the budget is transferred or shared
explicitly, and the parent trace contains a `handoff` step linked to the child run. The failure owner
(`parent` or `child`) is recorded on every handoff.

## Delegation (on-behalf-of)

```ts
const {token, claims} = await kernel.delegate({
  subjectId: "alice",
  scopes: ["tools:read"],
  subjectScopes: ["tools:read", "agents:run"],
  ttlSeconds: 300,
})
const outcome = await kernel.run("researcher", {
  goal: "Lis le dossier",
  principalId: "alice",
  delegationToken: token,
})
```

Tokens carry an issuer, audience, reduced scopes, expiration and a single-use `jti`. Only a hash is
persisted. Effective scopes are the intersection of the principal, agent identity, definition and
delegation scopes. An expired, replayed or out-of-audience token is refused and audited. In
production, inject a stable signing key (`delegationSigningKey`) from `@raiton/vault`; the default
random key is process-local and intended for tests and single-process demos.

## MCP client and server

```ts
const kernel = createAgentKernel(config, {
  mcpTransports: [new MemoryMcpTransport({catalog: {tools, call}})],
})
await kernel.trustMcpServer({name: "catalog", transport: "memory", allowedTools: ["lookup"]})
await kernel.registerMcpTools("catalog")
await kernel.run("researcher", {goal: "Capitale ?"}) // tool name: catalog.lookup
```

An MCP server is never contacted before trust registration, transport allowlisting, tool
allowlisting and schema pinning. A schema drift blocks the call (`AGENT-4029_MCP_SCHEMA_DRIFT`).
Quotas, scopes and tenant isolation apply to every invocation. Tool results remain untrusted data.

When `mcp.server.enabled` is true, `raiton agent serve` returns the manifest and the runtime exposes
`agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel` and `agent.replay` as
scoped MCP tools. Each call reuses the same CQRS handler and guards as REST and CLI.

## Replay

```ts
const strict = await kernel.replay(runId, {mode: "strict"}) // no provider or tool call
const live = await kernel.replay(runId, {mode: "live"})     // documented non-determinism
```

Strict replay restores recorded model responses, tool results and approval decisions, verifies
pinned agent/tool/model versions and fails on any unexplained divergence
(`AGENT-5008_REPLAY_MISMATCH`). Live replay lists its non-determinism manifest and never pretends to
be identical. The original run is never modified.

## Artifact Bridge

The Bolt is consumed through the Raiton **Artifact Bridge**, the default integration path. Its `package.json` declares:

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

The bridge discovers and mounts `AgentsPlugin`, `AgentsController`, `AgentOutboxProcessor`, the CQRS handlers, events and GraphQL resolvers. Application code does not call `app.register(new AgentsPlugin())` or mount a controller manually. The programmatic plugin stays available through `@raiton/agents/plugin` for integrations outside the bridge.

## Surfaces

- **REST**: `/agents/health`, `/agents/diagnostics`, `/agents/definitions`, `/agents/runs`, `/agents/run`, `/agents/approvals`, `/agents/replay`, `/agents/eval`, `/agents/handoff`, `/agents/handoffs`, `/agents/delegations`, `/agents/mcp/servers`, `/agents/mcp/discover`, `/agents/mcp/call`, `/agents/kill`, `/agents/revive`, `/agents/audit`, `/agents/retention`, `/agents/dsr`, `/agents/studio`, `/agents/outbox`, `/agents/readiness`.
- **CQRS**: `agent.run`, `agent.approve`, `agent.cancel`, `agent.replay`, `agent.eval`, `agent.inspect`, `agent.trace`, `agent.list`, `agent.runs`, `agent.approvals`, `agent.handoff`, `agent.delegate`, `agent.delegate.revoke`, `agent.mcp.trust`, `agent.mcp.discover`, `agent.mcp.call`, `agent.mcp.servers`, `agent.diagnostics`, `agent.kill`, `agent.revive`, `agent.audit.verify`, `agent.audit.export`, `agent.retention.purge`, `agent.dsr.export`, `agent.readiness`.
- **GraphQL**: queries `agents`, `runs`, `inspectRun`, `approvals`, `trace`, `evaluations`, `diagnostics`, `auditTrail`, `retention`; mutations `runAgent`, `approveAgent`, `cancelRun`, `replayRun`, `evaluateAgent`, `activateKillSwitch`, `releaseKillSwitch`, `dsrExport`.
- **CLI**: `raiton agent init|doctor|diagnostics|capabilities|list|new|run|inspect|eval|replay|handoff|delegate|revoke-delegation|generate|kill|revive|audit|retention|dsr|decide|attest|readiness|studio|outbox|mcp trust|mcp discover|mcp call|mcp list|serve`.
- **Studio**: `kernel.studio()` generates list/detail/action resources from the same contracts (WCAG 2.2 AA, localizable labels).
- **MCP server**: `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel`, `agent.replay`, with `agents:*` scopes and rate limiting.

## Repository map

| Path | Purpose |
|---|---|
| `source/types.ts` | Capabilities, entities, model contract and adapter contract. |
| `source/config.ts` | Defaults, presets, resolution and fail-closed validation. |
| `source/kernel.ts` | `AgentKernel`, services, health and `AgentRuntime`. |
| `source/registry.ts` | Definitions, immutable versions and publishing. |
| `source/tools.ts` | Tool registration, authorization, schema validation and execution. |
| `source/runner.ts` | Bounded planning loop, approvals, budgets, strict/live replay. |
| `source/memory.ts`, `identity.ts`, `approvals.ts` | Memory, identity/sandbox and approval services. |
| `source/handoff.ts`, `delegation.ts` | Bounded multi-agent handoff and on-behalf-of tokens. |
| `source/mcp-client.ts`, `mcp-server.ts` | Trusted MCP client and scoped agent-as-MCP server. |
| `source/replay.ts` | Deterministic replay plan from recorded traces. |
| `source/traces.ts`, `evals.ts` | Redacted traces, evaluation gate, versioned baselines and stable reports. |
| `source/observability.ts`, `audit.ts` | Metrics/spans/W3C context and hash-chained audit proofs. |
| `source/governance.ts`, `quotas.ts`, `jobs.ts` | Retention/DSR/legal hold, quotas/backpressure and outbox/DLQ. |
| `source/studio.ts`, `graphql/` | Generated Studio resources and GraphQL resolvers sharing the kernel. |
| `source/bounds.ts`, `manifest.ts`, `instance.ts` | Size caps/truncation proof, contract snapshot and duplicate-package guard. |
| `source/decorators.ts` | `@Agent`, `@Tool`, `@Memory` and artifact harvesting. |
| `source/cqrs/`, `controllers/`, `http/` | One handler per action, shared by every surface. |
| `source/cli/`, `commands/` | Golden path and administration. |
| `source/persistence/` | Canonical entities, SQL plan and adapter skeleton. |
| `source/adapters/sql.ts` | Reference SQL adapter over an injected query/execute driver. |
| `tests/` | Configuration, runtime, security, CLI and export tests. |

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
11. A run has a single writer through a CAS lease; a lost lease fails explicitly.
12. Traces are append-only revisions with a content hash; a rewrite is detected.
13. Untrusted tool, memory and MCP outputs are data, never system instructions.
14. Audit proofs form a SHA-256 chain; export and verification are available offline.
15. Legal hold always wins over retention; a purge or DSR produces a proof.
16. Quotas and `sandbox.maxConcurrency` are applied before execution, with explicit backpressure.
17. Truncation is never silent: size caps are configured and hashed in the step.
18. A duplicate physical package or an incomplete adapter fails closed.

## Trusted context (CQRS)

CQRS and CLI surfaces never trust `tenantId`, `principalId`, `actorId` or
`scopes` from a payload. Without a trusted resolver they reject those fields
(`AGENT-1009_SCOPE_ESCALATION_BLOCKED`) and, in multi-tenant mode, refuse the
operation. Supply the authenticated context explicitly:

```ts
createAgentKernel(config, {
  resolveContext: (payload) => ({
    tenantId: currentTenant(),
    principalId: currentPrincipal(),
    actorId: currentPrincipal(),
    scopes: currentPrincipalScopes(),
  }),
})
```

Effective scopes are the intersection of the principal mandate, the agent
identity and the definition ceiling. A client field is never additive.

## Execution hardening

- `maxSteps` counts model turns; trace lines are capped by `traces.maxSteps`.
- Budget is reserved before a paid model or tool call and reconciled after.
  `traces.maxSteps` and `tools.promptInjection` (`block`, `flag`, `off`) are
  configurable.
- The execution timeout excludes approval waiting (`activeMs`); approvals have
  their own expiry.
- Approval decisions are bound to tool name, version, schema hash, argument hash
  and tenant, and are re-authorized on resume with the original budget.
- Kill switches are checked before every model turn and every tool call.
- Traces are append-only: each record is a new `version` with `previousTraceId`
  and `contentHash`; tampering raises `AGENT-5009_TRACE_HASH_MISMATCH`.

## Governance and operations

See [Operations](./docs/operations.md) for the full reference.

- **Observability** (`observability.*`): counters, histograms and gauges for
  runs, latency, tokens, cost, tool calls, approvals, budget exhaustion and
  kill switches; W3C Trace Context (`traceparent`) is propagated on every run.
  Labels never contain tenant, principal, prompt or arguments. Sampling is
  configurable; disabled observability allocates no metric or log structure.
- **Audit chain** (`kernel.audit`): append-only records linked by SHA-256
  `previousHash`/`hash`; `verify()`, `export()` and `verifyExport()` detect any
  rewrite with `AGENT-5010_AUDIT_CHAIN_BROKEN`.
- **Retention, legal hold and DSR** (`kernel.governance`): per-entity retention
  matrix and classification, proven cascade purge, legal hold precedence,
  subject export/anonymize/delete, and `@raiton/vault`/`@raiton/compliance`
  hooks. Purges and DSR requests produce a hash proof and an audit record.
- **Quotas and backpressure** (`quotas.*`): per-tenant, per-agent and per-tool
  rates plus global, tenant and agent concurrency. `sandbox.maxConcurrency` is
  enforced; saturation raises `AGENT-3008_SANDBOX_LIMIT` with the dimension and
  `retryAt`, never a silent degradation.
- **Durable kill switches**: persisted in the adapter, reloaded on restart and
  visible to every instance; activation and release are audited and emit
  observability gauges.
- **Size caps** (`limits.*`): goal, input, tool arguments, tool result, step
  content, memory context and approval reason. Hard caps fail with
  `AGENT-4018_CONTEXT_LIMIT_EXCEEDED`; step truncation is explicit and stores
  `truncated`, `originalLength`, `contentHash` and `limitCategory`.
- **Evaluation baselines**: versioned dataset id/version/hash/classification,
  exact/contains/regex/tool matchers, baseline score/cost/latency comparison,
  `AGENT-7003_EVAL_BASELINE_MISSING` and stable JSON reports for CI.
- **Outbox and jobs**: lifecycle events are journaled in an idempotent outbox
  with deduplication, bounded retries, backoff and a dead-letter queue.
- **Diagnostics**: `/agents/diagnostics` covers model provider, observability,
  quotas, kill switches, legal holds, audit chain, adapter operation matrix and
  duplicate package detection. No secret or PII is exposed.
- **Approval quorum**: `approval.quorum` (or `AgentApprovalPolicy.quorum`)
  keeps an approval `pending` until enough distinct approvers accept; a denial is
  immediate and a repeated approver does not count twice.
- **Release readiness**: D1–D15, independent threat-model review, legal
  retention/residency, DSR owner, quorum and reference NFR are verified by
  signed attestations. See [Release readiness](./docs/release-readiness.md);
  `raiton agent readiness` blocks until every external signature is present.
- **NFR harness**: `bun run benchmark:nfr` measures health p95, run p95,
  concurrency, kill-switch propagation, quota refusal and restart RPO/RTO; use
  `--environment reference --output release/nfr.json` for certification.

## Commands

```bash
bun test tests          # 103 tests
bun run typecheck       # tsc --noEmit
bun source/bin/index.ts agent capabilities --json
bun source/bin/index.ts agent diagnostics --json
bun source/bin/index.ts agent audit --export --json
bun source/bin/index.ts agent retention --json
bun source/bin/index.ts agent studio --json
bun source/bin/index.ts agent readiness --json
bun source/bin/index.ts agent init --dry-run --json
```

## Boundaries

- Models, prompts, embeddings and costs belong to `@raiton/ai`.
- Vector retrieval belongs to `@raiton/knowledge`.
- Durable sagas and long-running human tasks belong to `@raiton/workflow`.
- Secrets belong to `@raiton/vault`; retention and DSR belong to `@raiton/compliance`.
- Arbitrary code execution and browser automation are explicit, permissioned external tools.
