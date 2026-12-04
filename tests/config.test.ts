import "reflect-metadata"
import {describe, expect, it} from "bun:test"
import {CAPABILITIES, CAPABILITY_DEFINITIONS, IMPLEMENTED_CAPABILITIES} from "../source/types.ts"
import {
  DEFAULT_AGENTS_CONFIG,
  normalizeCapability,
  resolveAgentsConfig,
  resolveCapabilities,
} from "../source/config.ts"
import {AgentError} from "../source/errors.ts"

describe("configuration", () => {
  it("resolves aliases, codes and transitive dependencies deterministically", () => {
    const resolved = resolveCapabilities(["traces", "core"])
    expect(resolved).toContain("foundation")
    expect(resolved).toContain("definitions")
    expect(resolved).toContain("tools")
    expect(resolved).toContain("planning")
    expect(resolved).toContain("traces")
    expect(resolved.indexOf("foundation")).toBeLessThan(resolved.indexOf("planning"))
  })

  it("normalizes capability codes and aliases", () => {
    expect(normalizeCapability("001")).toBe("foundation")
    expect(normalizeCapability("hitl")).toBe("human-in-the-loop")
    expect(normalizeCapability("TOOLS")).toBe("tools")
  })

  it("rejects unknown capabilities with a stable error", () => {
    expect(() => normalizeCapability("teleportation")).toThrow(AgentError)
    try {
      resolveAgentsConfig({capabilities: ["teleportation"]})
    } catch (error: any) {
      expect(error.code).toBe("AGENT-1002_CAPABILITY_UNKNOWN")
    }
  })

  it("resolves every documented capability as implemented", () => {
    for (const capability of CAPABILITIES) {
      const resolved = resolveCapabilities([capability])
      expect(resolved).toContain(capability)
    }
  })

  it("validates numeric bounds", () => {
    expect(() => resolveAgentsConfig({planning: {...DEFAULT_AGENTS_CONFIG.planning, maxSteps: 0}})).toThrow(AgentError)
    expect(() => resolveAgentsConfig({evals: {...DEFAULT_AGENTS_CONFIG.evals, threshold: 2}})).toThrow(AgentError)
  })

  it("exposes a coherent capability catalogue", () => {
    expect(CAPABILITY_DEFINITIONS).toHaveLength(CAPABILITIES.length)
    for (const definition of CAPABILITY_DEFINITIONS) {
      expect(CAPABILITIES).toContain(definition.id)
      for (const dependency of definition.requires) expect(CAPABILITIES).toContain(dependency)
    }
    for (const capability of IMPLEMENTED_CAPABILITIES) expect(CAPABILITIES).toContain(capability)
  })
})
