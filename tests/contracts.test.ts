import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {stableContractSnapshot} from "../source/manifest.ts"

const SNAPSHOT = path.join(import.meta.dir, "snapshots", "contracts.json")

describe("contract snapshots", () => {
  it("matches the versioned contract snapshot", async () => {
    const actual = stableContractSnapshot()
    if (process.env.UPDATE_SNAPSHOTS === "1") {
      fs.mkdirSync(path.dirname(SNAPSHOT), {recursive: true})
      fs.writeFileSync(SNAPSHOT, actual, "utf-8")
    }
    if (!fs.existsSync(SNAPSHOT)) {
      throw new Error(`Snapshot de contrats absent : ${SNAPSHOT}. Régénérer avec UPDATE_SNAPSHOTS=1.`)
    }
    expect(actual).toBe(fs.readFileSync(SNAPSHOT, "utf-8"))
  })

  it("contains no secret, token or raw PII", () => {
    const snapshot = fs.readFileSync(SNAPSHOT, "utf-8")
    expect(snapshot).not.toMatch(/(bearer\s+|sk-[a-z0-9]{6,}|api[-_]?key)/i)
  })

  it("keeps the operational documentation bilingual", () => {
    const root = path.join(import.meta.dir, "..")
    for (const file of ["README.md", "README.fr.md", "docs/operations.md", "docs/operations.fr.md", "docs/release-readiness.md", "docs/release-readiness.fr.md", "docs/threat-model.md", "docs/threat-model.fr.md", "docs/retention-policy.md", "docs/retention-policy.fr.md", "llms.txt"]) {
      expect(fs.existsSync(path.join(root, file))).toBe(true)
    }
    expect(fs.readFileSync(path.join(root, "README.md"), "utf-8")).toContain("[Français](./README.fr.md)")
    expect(fs.readFileSync(path.join(root, "README.fr.md"), "utf-8")).toContain("[English](./README.md)")
    expect(fs.readFileSync(path.join(root, "docs/operations.md"), "utf-8")).toContain("(./operations.fr.md)")
    expect(fs.readFileSync(path.join(root, "docs/release-readiness.md"), "utf-8")).toContain("(./release-readiness.fr.md)")
    expect(fs.readFileSync(path.join(root, "docs/threat-model.md"), "utf-8")).toContain("(./threat-model.fr.md)")
    expect(fs.readFileSync(path.join(root, "docs/retention-policy.md"), "utf-8")).toContain("(./retention-policy.fr.md)")
  })
})
