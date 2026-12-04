# Operations — @raiton/agents

**English** | [Français](./operations.fr.md)

This guide covers the operational guarantees added in contract `2.0.0`:
observability, audit, retention/DSR, quotas, durable kill switches, size caps,
evaluation baselines, outbox and diagnostics.

## Observability

Configuration:

```json
{
  "observability": {
    "enabled": true,
    "sampleRate": 0.2,
    "logFields": ["event", "code", "runId", "agentName", "tool", "traceId"],
    "maxLabelCardinality": 200,
    "alerts": {"failureRate": 0.25, "cost": 100, "expiredApprovals": 10, "activeKillSwitches": 1}
  }
}
```

- Every run receives a W3C `traceparent`; pass an incoming one with
  `kernel.run(agent, {goal, traceparent})`. The run stores `w3cTraceId`,
  `spanId`, `traceparent` and `traceSampled`.
- `kernel.observability.snapshot()` returns counters, histograms and gauges.
  `metrics` never carry raw tenant, principal, prompt, run id or arguments.
- `kernel.observability.alerts({...})` evaluates failure rate, cost, expired
  approvals and active kill switches. `kernel.alerts()` computes the same from
  the current metrics, approvals and kill switches; firing alerts appear in
  diagnostics.
- When `enabled` is false, no metric, span or log structure is allocated and the
  functional behaviour is unchanged.

Minimum metric names: `agent.runs.started`, `agent.runs.completed`,
`agent.runs.failed`, `agent.run.duration_ms`, `agent.tool.duration_ms`,
`agent.tool.failed`, `agent.budget.exhausted`, `agent.approvals.pending`,
`agent.kill_switch.active`, `agent.truncation.total`.

## Audit chain

`kernel.audit` records security-sensitive actions (`run.started`,
`run.completed`, `run.failed`, `approval.requested`, `approval.decided`,
`kill-switch.activated`, `kill-switch.released`, `quota.refused`,
`retention.purged`, `dsr.*`, `legal-hold.*`).

```ts
await kernel.audit.append({action: "manual.review", subjectType: "run", subjectId: runId})
const verification = await kernel.audit.verify()       // {valid, records, head, brokenAt}
const exported = await kernel.audit.export()           // verifiable JSON
kernel.audit.verifyExport(exported)                    // offline check
```

Each record has a contiguous `sequence`, `payloadHash`, `previousHash` and
`hash` (SHA-256). Any rewrite or deletion breaks the chain and raises
`AGENT-5010_AUDIT_CHAIN_BROKEN`. Audit retention is separate (365 days by
default) and should be aligned with the compliance policy.

## Retention, legal hold and DSR

The retention matrix lives in `governance.retentionDays` and is exposed by
`kernel.governance.retentionMatrix()` with a classification per entity
(`public`, `internal`, `confidential`, `personal`, `secret`).

```json
{
  "governance": {
    "enabled": true,
    "retentionDays": {"runs": 30, "steps": 30, "traces": 30, "memories": 30, "audits": 365},
    "legalHold": true,
    "dsrOwner": "@raiton/compliance",
    "residency": "eu-west",
    "residencyByTenant": {"acme": "eu-west", "us-client": "us-east"},
    "anonymizePrefix": "anon",
    "hooks": {"vault": true, "compliance": true}
  }
}
```

- `governance.purge(now?)` deletes expired records across runs, steps, traces,
  invocations, memories, approvals, replays, evals, handoffs and delegations.
  It returns `removed`, `held`, `byEntity` and a `proofHash`.
- Legal hold always wins: `placeLegalHold({scope, tenantId, principalId,
  reason})` blocks the purge and increments `held`.
- `exportSubject` gathers all records for a principal (runs and children,
  memories, delegations) and redacts secrets.
- `anonymizeSubject` replaces identifiers and content while keeping audit
  references. `deleteSubject` cascades deletion and produces a proof; it is
  refused under legal hold.
- Vault/compliance hooks are injected through `createAgentKernel(config,
  {governanceHooks: {vault, compliance}})`. The module owns the hooks, not the
  legal policy.

## Quotas and backpressure

```json
{
  "quotas": {
    "enabled": true,
    "tenantPerMinute": 600,
    "agentPerMinute": 300,
    "toolPerMinute": 1200,
    "maxConcurrentPerTenant": 100,
    "maxConcurrentPerAgent": 20,
    "backpressure": "reject",
    "queueTimeoutMs": 1000
  },
  "sandbox": {"maxConcurrency": 4}
}
```

Quotas are applied before the run and before each tool call.
`sandbox.maxConcurrency` is the global ceiling. A refusal raises
`AGENT-3008_SANDBOX_LIMIT` with `{dimension, limit, retryAt}`; `backpressure:
"queue"` waits up to `queueTimeoutMs` before refusing. Saturation is visible in
`kernel.quotas.snapshot()` and in diagnostics.

## Durable kill switches

```ts
kernel.sandbox.kill("tenant:acme", "incident SEC-42", {tenantId: "acme", activatedBy: "oncall"})
kernel.sandbox.kill("assistant", "incident")
kernel.sandbox.kill("*", "global stop")
await kernel.sandbox.listActive()
kernel.sandbox.revive("assistant", {actorId: "oncall"})
```

Switches are persisted in the adapter (`killSwitches`), reloaded on first check
after a restart and shared across instances using the same adapter. Every
activation/release is audited and gauged. A killed target fails the run with
`AGENT-3008_SANDBOX_LIMIT` (`dimension: kill-switch`).

## Size caps and truncation

`limits.*` defaults follow NFR-005: goal 32 KiB, input 256 KiB, tool arguments
1 MiB, tool result 1 MiB, step content 8 KiB, memory context 16 KiB and approval
reason 4 KiB.

- Goal/input over the hard cap: `AGENT-4018_CONTEXT_LIMIT_EXCEEDED`.
- Tool arguments over the cap: same error, before execution.
- Tool result, step content and memory context are truncated explicitly. The
  step stores `truncated`, `originalLength`, `contentHash` and `limitCategory`;
  the truncation marker contains the hash and the original size.
- `agent.truncation.total` counts truncations by category.

## Evaluation baselines

Datasets accept `{id, version, classification, scenarios}`. A scenario may use
`expected` (contains) or `expectation` with `exact`, `contains`, `regex`, `tool`
or `absentTool`; mark critical scenarios with `critical: true`.

```ts
const run = await kernel.evaluate("assistant", dataset, {
  gate: true,
  publishBaseline: true,
  requireBaseline: false,
})
kernel.evals.exportReport(run)   // stable JSON for CI
```

A missing baseline raises `AGENT-7003_EVAL_BASELINE_MISSING` when
`evals.requireBaseline` is true. A regression beyond
`evals.regressionTolerance` or below `evals.threshold` blocks the gate with the
faulty scenarios.

## Approval quorum

`approval.quorum` (default 1) or `AgentApprovalPolicy.quorum` requires distinct
approvers. An approval stays `pending` until the quorum is reached; a denial is
immediate; the same approver repeating the same decision is idempotent and does
not count twice. This makes the D12 arbitration executable.

## Release readiness

`raiton agent readiness` verifies the signed D1–D15 decisions, independent
threat-model review, legal retention/residency attestation, DSR owner, quorum
decision and reference NFR report. The gate is also exposed as
`POST /agents/readiness`, the CQRS query `agent.readiness` and the GraphQL query
`readiness`. See [Release readiness](./release-readiness.md).

## Outbox and jobs
Lifecycle events are journaled in an idempotent outbox before dispatch. The
outbox supports deduplication keys, bounded retries, backoff and a dead-letter
queue:

```ts
await kernel.outbox.stats()
await kernel.outbox.deadLetters()
await kernel.outbox.replayDeadLetter(id)
await kernel.outbox.retryFailed()
```

The `agent outbox` CLI exposes the same operations. `AgentOutboxProcessor`
(`@raiton/agents/jobs/queue`) is the optional Raiton queue worker that triggers
the same retry/cleanup paths; it never owns a second business path.

## NFR harness

`bun run benchmark:nfr` runs a reproducible local campaign (health latency, 100
sequential runs, 100 concurrent runs, kill-switch propagation, quota refusal)
and prints JSON. Archive the output with the release evidence; the reference
environment certification remains an external validation.

## Diagnostics

`GET /agents/diagnostics`, `kernel.health()` and `raiton agent diagnostics`
report `healthy|degraded|unhealthy` with one remediation per check. Checks
cover capabilities, adapter operation matrix, contract/rate range, model
provider, tools, migrations, agents, observability, quotas, kill switches,
legal holds, audit chain and duplicate package copies. The report never
contains a secret or raw PII.
