# Release readiness — @raiton/agents

**English** | [Français](./release-readiness.fr.md)

The spec §8.4 requires external decisions and attestations. This module owns
the verification, the signed evidence format and the gate; the product,
security, legal and compliance owners own the signatures.

## Evidence layout

```text
release/
  decisions.json      # D1..D15 signed decision records
  attestations.json   # threat-model, retention-policy, dsr-owner, quorum, nfr
  nfr.json            # output of benchmark:nfr on the reference environment
```

Files are versioned in the repository. A missing or invalid signature blocks
the release; it is never silently accepted.

## Sign a decision (D1–D15)

```bash
export RAITON_AGENTS_ATTESTATION_KEY="<shared-verification-key>"
bunx raiton agent decide D12 \
  --decision accepted \
  --owner "product-owner" \
  --role "product-owner" \
  --evidence "specs/001-agents-foundation/spec.md" \
  --json
```

`--decision` accepts `accepted`, `rejected` or `deferred`. The record is
HMAC-SHA256 signed over a canonical payload (kind, id, owner, role, subject,
independence, timestamp, sorted evidence, note).

## Sign an external attestation

```bash
bunx raiton agent attest threat-model \
  --owner "independent-reviewer" --role "security-reviewer" --independent \
  --evidence "docs/threat-model.md" --json

bunx raiton agent attest retention-policy \
  --owner "legal" --role "legal" --subject validated --json

bunx raiton agent attest dsr-owner \
  --owner "compliance" --role "compliance" --subject "@raiton/compliance" --json

bunx raiton agent attest quorum \
  --owner "product-owner" --role "product-owner" --subject single --json
```

`quorum` must match `approval.quorum`: `single` when the configuration uses one
approver, `quorum` when it uses two or more. `dsr-owner` must match
`governance.dsrOwner`.

## NFR campaign

```bash
NFR_ENVIRONMENT=reference bun run benchmark:nfr \
  --environment reference \
  --runs 100 --concurrency 100 \
  --output release/nfr.json
```

The harness measures health p95, run p95, 100 concurrent runs, kill-switch
propagation, quota refusal and a restart recovery (RPO/RTO). It exits non-zero
when a target fails. `release/nfr.example.json` documents the expected shape;
a `local-memory` report is explicitly non-certifying.

## Gate

```bash
bunx raiton agent readiness --key-env RAITON_AGENTS_ATTESTATION_KEY --json
```

The report checks:

- all D1–D15 decisions signed and `accepted`;
- threat model signed by an independent security reviewer;
- retention/residency policy signed by legal (see
  [Retention policy](./retention-policy.md));
- DSR owner signed by compliance and matching `governance.dsrOwner`;
- approval quorum decision matching `approval.quorum`;
- NFR targets met on a non-local environment.

`status = "ready"` only when every check passes. The CQRS query
`agent.readiness` exposes the same gate to applications.

## Quorum support

`approval.quorum` (default `1`) and `AgentApprovalPolicy.quorum` allow a
per-agent quorum. An approval remains `pending` until enough distinct approvers
accept; one denial is immediate; a repeated decision by the same approver is
idempotent and does not count twice. This makes the D12 arbitration executable
rather than documentary.
