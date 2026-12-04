# Threat model — @raiton/agents

**English** | [Français](./threat-model.fr.md)

This document supports the independent security review required by spec §8.4.
It is a review input, not proof of review: the signed `threat-model`
attestation records the reviewer, independence and evidence.

## Assets

- Agent definitions, prompts, instructions and versions.
- Tool credentials, egress permissions and MCP trust registry.
- Runs, steps, traces, memory, approvals, audit proofs and DSR evidence.
- Tenant/principal identity, budgets and kill switches.

## Trust boundaries

1. Client → REST/GraphQL/CQRS/CLI: identity fields are untrusted.
2. Agent → model: prompts and tool schemas; model output is untrusted.
3. Agent → tool/MCP: outputs are untrusted data, never instructions.
4. Core → adapter: persistence is trusted only through the declared operation
   matrix and CAS.
5. Core → vault/compliance: policy hooks are external and audited.

## STRIDE table

| Threat | Example | Control |
|---|---|---|
| Spoofing | Client supplies `tenantId`, `scopes` or `decidedBy` | Server-side context resolution, `AGENT-1009`, signed delegation tokens |
| Tampering | Rewriting a trace or audit record | Append-only traces with `contentHash`; audit `previousHash` chain, `AGENT-5009`/`AGENT-5010` |
| Repudiation | Denying an approval or kill switch | Bound approvals, audit chain, signed attestations |
| Information disclosure | Cross-tenant IDOR, PII in logs | Object authorization, redaction at source, log allowlist, no tenant labels |
| Denial of service | Run flood, tool flood, wallet drain | Quotas, `sandbox.maxConcurrency`, backpressure, budget reservation |
| Elevation of privilege | Scope escalation, self-approval, TOCTOU tool swap | Scope intersection, approval binding, quorum, re-authorization on resume |
| Prompt injection | Tool/MCP output asks to ignore instructions | Untrusted-data guardrail, `AGENT-4019`, outputs never concatenated as system instructions |
| Supply chain | Untrusted MCP server, duplicate package | Trust registry, transport/tool allowlist, schema drift, package-root detection |
| Data retention abuse | Legal hold ignored, DSR leaves orphans | Retention matrix, hold precedence, cascade proof, DSR attestation |
| Model compromise | Provider returns malformed or costly output | Validation, budget reservation, timeout, strict replay |

## Residual risks

- Independent security review and legal retention/residency validation are
  external signatures, tracked by `agent readiness`.
- Reference-environment NFR certification is external; local results are
  explicitly non-certifying.
- MCP transport security depends on the host-provided transport (TLS, auth).
- Vault encryption and compliance orchestration depend on the integrating
  modules; this module only exposes the hooks and proofs.
