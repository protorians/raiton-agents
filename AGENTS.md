# AGENTS.md — working on `@raiton/agents`

## Mission

Maintain an agent-native runtime for Raiton. The module owns deployable agent
artifacts, bounded planning, tool execution, memory, identity, human approvals,
sandbox limits, traces, replay and evaluations. It owns no model provider and
no durable workflow engine.

## Repository map

| Path | Purpose |
|---|---|
| `source/types.ts` | Canonical capabilities, entities, model and adapter contracts. |
| `source/config.ts` | Defaults, presets, capability resolution and fail-closed validation. |
| `source/errors.ts` | Stable public error catalogue. |
| `source/kernel.ts` | `AgentKernel`, services, health and `AgentRuntime`. |
| `source/registry.ts` | Definitions, immutable versions, publishing and artifact harvesting. |
| `source/tools.ts` | Tool registration, authorization, schema validation and execution. |
| `source/runner.ts` | Bounded ReAct loop, approvals, budgets, cancellation and replay. |
| `source/handoff.ts`, `delegation.ts` | Bounded handoff, cycle detection, budget transfer and on-behalf-of tokens. |
| `source/mcp-client.ts`, `mcp-server.ts` | Trusted MCP client and scoped agent-as-MCP server. |
| `source/replay.ts` | Deterministic replay plan built from recorded traces. |
| `source/memory.ts`, `identity.ts`, `approvals.ts` | Memory, identity/sandbox and approvals. |
| `source/traces.ts`, `evals.ts` | Redacted traces, evaluation gates and versioned baselines. |
| `source/observability.ts`, `audit.ts` | Metrics/spans/W3C context and hash-chained audit proofs. |
| `source/governance.ts`, `quotas.ts`, `jobs.ts` | Retention/DSR/legal hold, quotas/backpressure and outbox/DLQ. |
| `source/studio.ts`, `graphql/` | Generated Studio resources and GraphQL resolvers. |
| `source/bounds.ts`, `manifest.ts`, `instance.ts` | Size caps/truncation proof, contract snapshots and duplicate-package guard. |
| `source/attestation.ts`, `readiness.ts` | Signed external attestations and release-readiness gate (D1–D15, NFR, legal, security). |
| `source/decorators.ts` | `@Agent`, `@Tool`, `@Memory` and harvest. |
| `source/cqrs/`, `controllers/`, `http/` | Surfaces; one handler per action. |
| `source/cli/`, `commands/` | CLI golden path and administration. |
| `source/persistence/` | Canonical entities, SQL plan and adapter skeleton. |
| `tests/` | Configuration, runtime, security, CLI and export tests. |
| `specs/001-agents-foundation/` | SpecKit specification and quality checklist. |

## Non-negotiable rules

1. **No secret or raw PII** in logs, errors, events, traces or snapshots.
2. **Tenant, principal, actor and scopes server-side only.** Ignore or reject
   client-provided identity and audit the attempt.
3. **No provider SDK import in the core.** The runtime depends on `AgentModel`.
4. **No implicit approval.** A sensitive tool always suspends the run.
5. **No tool execution without authorization.** Check definition, scopes and sandbox first.
6. **Fail closed** for configuration, identity, budgets and capability composition.
7. **Every run is bounded** by steps, tool calls, tokens, cost and time.
8. **Idempotent runs.** Same key + same payload returns the same run; different payload is a conflict.
9. **Append-only steps and traces.** Never rewrite history to hide a failure.
10. **Do not import** `@raiton/ai`, `knowledge`, `studio`, `vault` or `compliance` from the core.

## Development workflow

```bash
bun install
bun test tests
bun run typecheck
```

Before adding a capability:

- Add its definition, dependencies and implemented status in `source/types.ts`.
- Add adapter repositories and map them in `source/adapters/memory.ts`.
- Add configuration defaults and validation in `source/config.ts`.
- Implement the service with typed errors from `source/errors.ts`.
- Expose CQRS, HTTP and CLI; keep one handler per action.
- Add tests covering success, refusal, tenant isolation, budgets and redaction.
- Update `README.md`, `README.fr.md`, `llms.txt`, `docs/errors.md` and the spec.

## Tool checklist

- JSON Schema input, strict additional properties when relevant.
- Explicit scopes and `sensitive` flag.
- Timeout and actionable failure.
- No secret in arguments, results or events.
- Contract test on the memory adapter and at least one refusal path.

## Definition of done

- `bun test tests` green, `bun run typecheck` green.
- The offline golden path still works.
- No secret or PII leak in snapshots.
- Documentation and error catalogue updated.
- Public contract changes are major-versioned with a migration note.
