import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {
  CAPABILITIES,
  CAPABILITY_BY_CODE,
  CAPABILITY_BY_ID,
  CAPABILITY_DEFINITIONS,
  IMPLEMENTED_CAPABILITIES,
  type AgentMode,
  type AgentsConfig,
  type AgentsConfigInput,
  type CapabilityId,
  type CapabilityInput,
  type PlanningStrategy,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export const CONTRACT_VERSION = "2.0.0"
export const RAITON_SUPPORTED_RANGE = ">=6.22.0-beta.48 <7.0.0"
export const CONFIG_VERSION = 1
export const CONFIG_FILE = "raiton-agents.config.json"

export const PRESETS = ["local", "team", "regulated"] as const
export type Preset = (typeof PRESETS)[number]

const STRATEGIES: PlanningStrategy[] = ["react", "plan-execute", "router", "supervisor"]
const MODES: AgentMode[] = ["single", "multi"]

export const DEFAULT_AGENTS_CONFIG: AgentsConfig = {
  mode: "single",
  capabilities: [...IMPLEMENTED_CAPABILITIES],
  defaultModel: "fake-agent",
  planning: {
    strategy: "react",
    maxSteps: 8,
    maxToolCalls: 16,
    timeoutMs: 120_000,
  },
  budget: {
    currency: "USD",
  },
  approval: {
    requiredFor: [],
    ttlSeconds: 3_600,
    onExpiry: "cancel",
    allowSelfApproval: false,
    quorum: 1,
  },
  handoff: {
    maxDepth: 3,
    budgetMode: "transfer",
    allowedTargets: [],
    failureOwner: "parent",
  },
  delegation: {
    enabled: true,
    ttlSeconds: 900,
    audience: "raiton-agents",
    issuer: "raiton-agents",
    singleUse: true,
  },
  sandbox: {
    allowedScopes: [
      "agents:run",
      "agents:read",
      "agents:approve",
      "agents:control",
      "agents:replay",
    ],
    deniedTools: [],
    maxConcurrency: 4,
  },
  quotas: {
    enabled: true,
    tenantPerMinute: 600,
    agentPerMinute: 300,
    toolPerMinute: 1_200,
    maxConcurrentPerTenant: 100,
    maxConcurrentPerAgent: 20,
    backpressure: "reject",
    queueTimeoutMs: 1_000,
  },
  observability: {
    enabled: true,
    sampleRate: 1,
    logFields: [
      "event",
      "code",
      "status",
      "runId",
      "agentId",
      "agentName",
      "tool",
      "decision",
      "durationMs",
      "tokens",
      "cost",
      "tenantBucket",
      "correlationId",
      "traceId",
      "spanId",
      "traceparent",
    ],
    maxLabelCardinality: 200,
    alerts: {
      failureRate: 0.25,
      cost: 100,
      expiredApprovals: 10,
      activeKillSwitches: 1,
    },
  },
  limits: {
    goal: 32 * 1024,
    input: 256 * 1024,
    toolArguments: 1 * 1024 * 1024,
    toolResult: 1 * 1024 * 1024,
    stepContent: 8 * 1024,
    memoryContext: 16 * 1024,
    approvalReason: 4 * 1024,
  },
  governance: {
    enabled: true,
    retentionDays: {
      agents: 0,
      versions: 0,
      runs: 30,
      steps: 30,
      traces: 30,
      invocations: 30,
      memories: 30,
      approvals: 30,
      replays: 30,
      evals: 90,
      handoffs: 30,
      delegations: 30,
      audits: 365,
    },
    legalHold: true,
    dsrOwner: "@raiton/compliance",
    residency: "global",
    residencyByTenant: {},
    anonymizePrefix: "anon",
    hooks: {
      vault: false,
      compliance: false,
    },
  },
  jobs: {
    enabled: true,
    maxAttempts: 3,
    retryDelayMs: 1_000,
    deduplication: true,
    deadLetter: true,
  },
  memory: {
    enabled: true,
    longTerm: false,
    maxRecords: 1_000,
    maxTokens: 4_000,
    ttlDays: 30,
  },
  traces: {
    enabled: true,
    redact: true,
    retentionDays: 30,
    captureRaw: false,
    maxSteps: 1_000,
  },
  evals: {
    datasetDir: "./agents/evals",
    threshold: 0.8,
    gate: true,
    requireBaseline: false,
    regressionTolerance: 0,
  },
  mcp: {
    client: {
      servers: [],
      timeoutMs: 30_000,
      allowedTransports: ["memory", "http", "sse", "stdio"],
      quotaPerMinute: 120,
      schemaPolicy: "block",
    },
    server: {
      enabled: false,
      scopes: ["agents:run", "agents:read", "agents:approve", "agents:control", "agents:replay"],
      rateLimitPerMinute: 60,
    },
  },
  tools: {
    autoDiscover: true,
    allowExternal: false,
    requireScopes: true,
    promptInjection: "block",
  },
  persistence: {
    orm: null,
    directory: "source/database",
    dialect: "postgres",
  },
}

const PRESET_VALUES: Record<Preset, AgentsConfigInput> = {
  local: {},
  team: {
    mode: "multi",
    capabilities: [...IMPLEMENTED_CAPABILITIES],
    approval: {...DEFAULT_AGENTS_CONFIG.approval, requiredFor: []},
    sandbox: {...DEFAULT_AGENTS_CONFIG.sandbox, maxConcurrency: 16},
    memory: {...DEFAULT_AGENTS_CONFIG.memory, longTerm: true},
  },
  regulated: {
    mode: "multi",
    capabilities: [...IMPLEMENTED_CAPABILITIES],
    approval: {...DEFAULT_AGENTS_CONFIG.approval, requiredFor: ["*"], ttlSeconds: 900},
    sandbox: {...DEFAULT_AGENTS_CONFIG.sandbox, maxConcurrency: 8},
    traces: {...DEFAULT_AGENTS_CONFIG.traces, retentionDays: 365, captureRaw: false},
    memory: {...DEFAULT_AGENTS_CONFIG.memory, ttlDays: 365},
  },
}

export function presetConfig(preset: Preset): AgentsConfigInput {
  const value = PRESET_VALUES[preset]
  return JSON.parse(JSON.stringify(value)) as AgentsConfigInput
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function mergeDefined<T extends Record<string, any>>(base: T, patch?: Record<string, any>): T {
  const result: Record<string, any> = {...base}
  if (!patch) return result as T
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = mergeDefined(base[key], value)
    } else {
      result[key] = value
    }
  }
  return result as T
}

export function normalizeCapability(input: CapabilityInput): CapabilityId {
  const raw = String(input ?? "").trim().toLowerCase()
  if (!raw) throw new AgentError(AGENT_ERRORS.CAPABILITY_UNKNOWN, {capability: input})
  if ((CAPABILITIES as readonly string[]).includes(raw)) return raw as CapabilityId
  const byCode = CAPABILITY_BY_CODE[raw]
  if (byCode) return byCode.id
  const byAlias = CAPABILITY_DEFINITIONS.find(definition =>
    definition.aliases.some(alias => alias.toLowerCase() === raw),
  )
  if (byAlias) return byAlias.id
  throw new AgentError(AGENT_ERRORS.CAPABILITY_UNKNOWN, {
    capability: input,
    available: CAPABILITIES,
  })
}

export function resolveCapabilities(input: CapabilityInput[] = [...IMPLEMENTED_CAPABILITIES]): CapabilityId[] {
  const selected = new Set<CapabilityId>()
  const visit = (capability: CapabilityId): void => {
    if (selected.has(capability)) return
    selected.add(capability)
    for (const dependency of CAPABILITY_BY_ID[capability].requires) visit(dependency)
  }
  for (const value of input) visit(normalizeCapability(value))
  return CAPABILITIES.filter(capability => selected.has(capability))
}

export function validateCapabilityComposition(config: AgentsConfig): void {
  for (const capability of config.capabilities) {
    const definition = CAPABILITY_BY_ID[capability]
    if (!definition) throw new AgentError(AGENT_ERRORS.CAPABILITY_UNKNOWN, {capability})
    for (const dependency of definition.requires) {
      if (!config.capabilities.includes(dependency)) {
        throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {
          capability,
          missing: dependency,
        })
      }
    }
    if (!IMPLEMENTED_CAPABILITIES.includes(capability)) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_NOT_IMPLEMENTED, {
        capability,
        implemented: IMPLEMENTED_CAPABILITIES,
      })
    }
  }
}

function assertRange(value: number, field: string, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field, value, min, max})
  }
}

export function resolveAgentsConfig(input: AgentsConfigInput = {}): AgentsConfig {
  const mode = input.mode ?? DEFAULT_AGENTS_CONFIG.mode
  if (!MODES.includes(mode)) throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "mode", value: mode})

  const config = mergeDefined(DEFAULT_AGENTS_CONFIG as any, input as any) as AgentsConfig
  config.mode = mode
  config.capabilities = resolveCapabilities(input.capabilities ?? DEFAULT_AGENTS_CONFIG.capabilities)

  if (!STRATEGIES.includes(config.planning.strategy)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "planning.strategy", value: config.planning.strategy})
  }
  assertRange(config.planning.maxSteps, "planning.maxSteps", 1, 100)
  assertRange(config.planning.maxToolCalls, "planning.maxToolCalls", 0, 1_000)
  assertRange(config.planning.timeoutMs, "planning.timeoutMs", 1_000, 3_600_000)
  assertRange(config.approval.ttlSeconds, "approval.ttlSeconds", 30, 2_592_000)
  assertRange(config.approval.quorum, "approval.quorum", 1, 20)
  if (!["cancel", "escalate"].includes(config.approval.onExpiry)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "approval.onExpiry", value: config.approval.onExpiry})
  }
  assertRange(config.handoff.maxDepth, "handoff.maxDepth", 1, 20)
  if (!["transfer", "share"].includes(config.handoff.budgetMode)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "handoff.budgetMode", value: config.handoff.budgetMode})
  }
  if (!["parent", "child"].includes(config.handoff.failureOwner)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "handoff.failureOwner", value: config.handoff.failureOwner})
  }
  assertRange(config.delegation.ttlSeconds, "delegation.ttlSeconds", 30, 86_400)
  if (!config.delegation.audience.trim()) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "delegation.audience"})
  }
  if (!config.delegation.issuer.trim()) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "delegation.issuer"})
  }
  assertRange(config.sandbox.maxConcurrency, "sandbox.maxConcurrency", 1, 1_000)
  assertRange(config.quotas.tenantPerMinute, "quotas.tenantPerMinute", 1, 1_000_000)
  assertRange(config.quotas.agentPerMinute, "quotas.agentPerMinute", 1, 1_000_000)
  assertRange(config.quotas.toolPerMinute, "quotas.toolPerMinute", 1, 1_000_000)
  assertRange(config.quotas.maxConcurrentPerTenant, "quotas.maxConcurrentPerTenant", 1, 100_000)
  assertRange(config.quotas.maxConcurrentPerAgent, "quotas.maxConcurrentPerAgent", 1, 100_000)
  if (!["reject", "queue"].includes(config.quotas.backpressure)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "quotas.backpressure", value: config.quotas.backpressure})
  }
  assertRange(config.quotas.queueTimeoutMs, "quotas.queueTimeoutMs", 0, 60_000)
  assertRange(config.observability.sampleRate, "observability.sampleRate", 0, 1)
  assertRange(config.observability.maxLabelCardinality, "observability.maxLabelCardinality", 1, 10_000)
  if (!Array.isArray(config.observability.logFields)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "observability.logFields"})
  }
  for (const key of ["goal", "input", "toolArguments", "toolResult", "stepContent", "memoryContext", "approvalReason"] as const) {
    assertRange(config.limits[key], `limits.${key}`, 64, 64 * 1024 * 1024)
  }
  for (const [entity, days] of Object.entries(config.governance.retentionDays)) {
    assertRange(days, `governance.retentionDays.${entity}`, 0, 3_650)
  }
  if (!config.governance.dsrOwner.trim()) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "governance.dsrOwner"})
  }
  for (const [tenant, residency] of Object.entries(config.governance.residencyByTenant ?? {})) {
    if (!String(residency).trim()) throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: `governance.residencyByTenant.${tenant}`})
  }
  assertRange(config.jobs.maxAttempts, "jobs.maxAttempts", 1, 100)
  assertRange(config.jobs.retryDelayMs, "jobs.retryDelayMs", 0, 3_600_000)
  assertRange(config.memory.maxRecords, "memory.maxRecords", 0, 1_000_000)
  if (config.memory.maxTokens !== undefined) assertRange(config.memory.maxTokens, "memory.maxTokens", 0, 1_000_000)
  assertRange(config.memory.ttlDays, "memory.ttlDays", 0, 3_650)
  assertRange(config.traces.retentionDays, "traces.retentionDays", 0, 3_650)
  assertRange(config.traces.maxSteps, "traces.maxSteps", 1, 1_000_000)
  if (!["off", "flag", "block"].includes(config.tools.promptInjection)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "tools.promptInjection", value: config.tools.promptInjection})
  }
  assertRange(config.evals.threshold, "evals.threshold", 0, 1)
  assertRange(config.evals.regressionTolerance, "evals.regressionTolerance", 0, 1)
  assertRange(config.mcp.client.timeoutMs, "mcp.client.timeoutMs", 100, 600_000)
  assertRange(config.mcp.client.quotaPerMinute, "mcp.client.quotaPerMinute", 1, 1_000_000)
  assertRange(config.mcp.server.rateLimitPerMinute, "mcp.server.rateLimitPerMinute", 1, 1_000_000)
  if (!["block", "allow"].includes(config.mcp.client.schemaPolicy)) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "mcp.client.schemaPolicy", value: config.mcp.client.schemaPolicy})
  }
  if (!Array.isArray(config.mcp.client.allowedTransports) || config.mcp.client.allowedTransports.length === 0) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "mcp.client.allowedTransports"})
  }
  for (const transport of config.mcp.client.allowedTransports) {
    if (!["memory", "http", "sse", "stdio"].includes(transport)) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {
        field: "mcp.client.allowedTransports",
        value: transport,
      })
    }
  }
  if (!config.defaultModel.trim()) {
    throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "defaultModel"})
  }
  if (config.budget.maxTokens !== undefined) assertRange(config.budget.maxTokens, "budget.maxTokens", 0, 100_000_000)
  if (config.budget.maxCost !== undefined) assertRange(config.budget.maxCost, "budget.maxCost", 0, 1_000_000)
  validateCapabilityComposition(config)
  return config
}

export function configPath(workdir: string): string | null {
  const candidates = [
    CONFIG_FILE,
    "raiton.agents.json",
  ]
  for (const candidate of candidates) {
    const target = path.join(workdir, candidate)
    if (fs.existsSync(target)) return target
  }
  return null
}

export async function loadProjectConfig(workdir: string): Promise<AgentsConfigInput> {
  const file = configPath(workdir)
  if (file) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"))
      return isPlainObject(parsed) ? parsed : {}
    } catch (error: any) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {
        file: path.relative(workdir, file),
        message: error?.message ?? String(error),
      })
    }
  }
  for (const candidate of ["raiton.config.ts", "raiton.config.js", "raiton.config.mjs"]) {
    const target = path.join(workdir, candidate)
    if (!fs.existsSync(target)) continue
    try {
      const module = await import(pathToFileURL(target).href)
      const value = module.default ?? module.config ?? {}
      const agents = value.agents ?? value.agent ?? value.module
      return isPlainObject(agents) ? agents : {}
    } catch (error: any) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {
        file: candidate,
        message: error?.message ?? String(error),
      })
    }
  }
  return {}
}

export async function loadResolvedConfig(workdir: string): Promise<AgentsConfig> {
  return resolveAgentsConfig(await loadProjectConfig(workdir))
}

export function writeProjectConfig(workdir: string, config: AgentsConfigInput): string {
  const target = path.join(workdir, CONFIG_FILE)
  fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, "utf-8")
  return target
}

export function capabilitySummary(config: AgentsConfig): Array<{id: CapabilityId; enabled: boolean; implemented: boolean}> {
  return CAPABILITIES.map(id => ({
    id,
    enabled: config.capabilities.includes(id),
    implemented: IMPLEMENTED_CAPABILITIES.includes(id),
  }))
}
