# Retention and residency policy — @raiton/agents

**English** | [Français](./retention-policy.fr.md)

This document is the technical review input for the legal validation required by
spec §8.4. The enforceable defaults live in `governance.retentionDays`; legal
sign-off is recorded by the signed `retention-policy` attestation.

## Default retention matrix

| Entity | Classification | Default days | Purge |
|---|---|---:|---|
| `agents` | internal | keep | manual |
| `versions` | internal | keep | manual |
| `runs` | confidential | 30 | cascade |
| `steps` | confidential | 30 | cascade |
| `traces` | confidential | 30 | cascade |
| `invocations` | confidential | 30 | cascade |
| `memories` | personal | 30 | cascade |
| `approvals` | confidential | 30 | cascade |
| `replays` | confidential | 30 | cascade |
| `evals` | internal | 90 | cascade |
| `handoffs` | confidential | 30 | cascade |
| `delegations` | confidential | 30 | cascade |
| `audits` | internal | 365 | manual |

The `regulated` preset raises trace and memory retention to 365 days. Every
entity is classified; a retention of `0` means "keep until manually reviewed",
not "delete immediately".

## Legal hold

A legal hold is evaluated before any purge and always wins. Holds are scoped to
`all`, `tenant`, `principal`, `agent` or `run`, are audited on placement and
release, and produce a reference on every blocked purge.

## DSR

- Export gathers runs and children, memories, delegations and approvals,
  applies the same redaction as consultation, and records a proof hash.
- Anonymization replaces principal and actor identifiers with
  `anonymizePrefix-<hash>` and clears step/memory content.
- Deletion cascades through steps, traces, invocations, approvals, replays,
  handoffs and memories, records deleted/anonymized/retained counts, and
  refuses under legal hold.
- The DSR owner is `governance.dsrOwner`; the signed `dsr-owner` attestation
  must match it.

## Residency

`governance.residency` sets the global default and
`governance.residencyByTenant` overrides it per tenant when the storage adapter
supports it. The module exposes the policy; the adapter is responsible for
physical placement. Cross-border transfer requires a signed legal attestation.

## Open legal questions

1. Are the default 30/90/365-day periods acceptable for each entity?
2. Is the audit proof retention compatible with the applicable jurisdiction?
3. Is per-tenant residency required for any active tenant?
4. Does the DSR deletion proof satisfy the regulator's evidence requirement?
5. Are legal holds time-bounded or reviewed periodically?
