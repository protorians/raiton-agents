import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {AgentsCliService} from "../source/cli/service.ts"
import {ATTESTATION_KEY_ENV, signAttestation, verifyAttestation} from "../source/attestation.ts"
import {DECISION_CATALOG, evaluateReadiness} from "../source/readiness.ts"
import {resolveAgentsConfig} from "../source/config.ts"

const created: string[] = []
const KEY = "test-attestation-key"

function workspace(): string {
  const directory = fs.mkdtempSync(path.join(process.cwd(), ".tmp-agents-readiness-"))
  created.push(directory)
  return directory
}

afterEach(() => {
  delete process.env[ATTESTATION_KEY_ENV]
  for (const directory of created.splice(0)) fs.rmSync(directory, {recursive: true, force: true})
})

describe("release readiness", () => {
  it("signs and verifies attestations", () => {
    const record = signAttestation({
      kind: "threat-model",
      id: "tm-1",
      owner: "reviewer",
      role: "security-reviewer",
      independent: true,
      evidence: ["docs/threat-model.md"],
    }, KEY)
    expect(verifyAttestation(record, KEY)).toBe(true)
    expect(verifyAttestation(record, "other-key")).toBe(false)
    expect(verifyAttestation({...record, owner: "attacker"}, KEY)).toBe(false)
  })

  it("blocks readiness until every decision and attestation is signed", () => {
    const config = resolveAgentsConfig({})
    const report = evaluateReadiness({}, config, {key: KEY})
    expect(report.status).toBe("blocked")
    expect(report.checks.filter(check => check.id.startsWith("decision:"))).toHaveLength(DECISION_CATALOG.length)
    expect(report.summary.pending).toBeGreaterThan(0)
  })

  it("reaches ready with signed decisions, attestations and reference NFR", async () => {
    const directory = workspace()
    const service = new AgentsCliService(directory)
    process.env[ATTESTATION_KEY_ENV] = KEY

    for (const decision of DECISION_CATALOG) {
      const record = await service.decide({
        id: decision.id,
        decision: "accepted",
        owner: "product-owner",
        role: "product-owner",
        evidence: ["specs/001-agents-foundation/spec.md"],
      })
      expect(record.code).toBe(0)
    }
    for (const input of [
      {kind: "threat-model", owner: "independent-reviewer", role: "security-reviewer", independent: true, subject: "reviewed"},
      {kind: "retention-policy", owner: "legal", role: "legal", subject: "validated"},
      {kind: "dsr-owner", owner: "compliance", role: "compliance", subject: "@raiton/compliance"},
      {kind: "quorum", owner: "product-owner", role: "product-owner", subject: "single"},
    ]) {
      const record = await service.attest({...input, evidence: ["release/evidence"]})
      expect(record.code).toBe(0)
    }
    fs.mkdirSync(path.join(directory, "release"), {recursive: true})
    fs.writeFileSync(path.join(directory, "release", "nfr.json"), JSON.stringify({
      environment: "reference",
      health: {p95Ms: 10},
      runs: {p95Ms: 20},
      concurrency: {failures: 0},
      killSwitchPropagation: {ok: true},
      quotaRefusal: {ok: true},
      recovery: {rpo: 0, rtoMs: 100},
    }), "utf-8")

    const readiness = await service.readiness({})
    expect(readiness.code).toBe(0)
    expect((readiness.data as any).status).toBe("ready")
  })

  it("rejects a local NFR report as non-certifying", () => {
    const config = resolveAgentsConfig({})
    const signed = (input: Parameters<typeof signAttestation>[0]) => signAttestation(input, KEY)
    const decisions = Object.fromEntries(DECISION_CATALOG.map(decision => [decision.id, signed({
      kind: "decision",
      id: decision.id,
      owner: "product",
      role: "product-owner",
      subject: "accepted",
      evidence: [],
    })]))
    const attestations = [
      signed({kind: "threat-model", id: "tm", owner: "security", role: "security-reviewer", independent: true, evidence: []}),
      signed({kind: "retention-policy", id: "ret", owner: "legal", role: "legal", evidence: []}),
      signed({kind: "dsr-owner", id: "dsr", owner: "compliance", role: "compliance", subject: config.governance.dsrOwner, evidence: []}),
      signed({kind: "quorum", id: "q", owner: "product", role: "product-owner", subject: "single", evidence: []}),
    ]
    const report = evaluateReadiness({
      decisions,
      attestations,
      nfr: {
        environment: "local-memory",
        health: {p95Ms: 1},
        runs: {p95Ms: 1},
        concurrency: {failures: 0},
        killSwitchPropagation: {ok: true},
        quotaRefusal: {ok: true},
        recovery: {rpo: 0, rtoMs: 1},
      },
    }, config, {key: KEY})
    expect(report.status).toBe("blocked")
    expect(report.checks.find(check => check.id === "nfr-environment")?.status).toBe("fail")
  })
})
