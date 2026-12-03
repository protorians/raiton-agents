/**
 * Public domain types of @raiton/agents.
 *
 * The module is model-, ORM- and UI-agnostic. These types are the canonical
 * model consumed by the runtime, the memory adapter, the tool registry and
 * every generated persistence adapter.
 */

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export const CAPABILITIES = [
  "foundation",
  "definitions",
  "tools",
  "memory",
  "planning",
  "handoff",
  "identity",
  "delegation",
  "human-in-the-loop",
  "mcp-client",
  "mcp-server",
  "sandbox",
  "traces",
  "evals",
] as const

export type CapabilityId = (typeof CAPABILITIES)[number]

export const CAPABILITY_CODES = {
  foundation: "001",
  definitions: "002",
  tools: "003",
  memory: "004",
  planning: "005",
  handoff: "006",
  identity: "007",
  delegation: "008",
  "human-in-the-loop": "009",
  "mcp-client": "010",
  "mcp-server": "011",
  sandbox: "012",
  traces: "013",
  evals: "014",
} as const

export type CapabilityCode = (typeof CAPABILITY_CODES)[CapabilityId]
export type CapabilityInput = CapabilityId | CapabilityCode | string

export interface CapabilityDefinition {
  id: CapabilityId
  code: CapabilityCode
  label: string
  summary: string
  requires: readonly CapabilityId[]
  aliases: readonly string[]
  service: string | null
}

export const CAPABILITY_DEFINITIONS: readonly CapabilityDefinition[] = [
  {
    id: "foundation",
    code: "001",
    label: "Socle et configuration",
    summary: "Noyau, configuration validée, adaptateur de persistance, plugin Raiton, diagnostic et cycle de vie.",
    requires: [],
    aliases: ["core", "socle", "base"],
    service: "AgentKernel",
  },
  {
    id: "definitions",
    code: "002",
    label: "Définitions d'agents",
    summary: "Artifacts *.agent.ts, décorateurs @Agent/@Tool/@Memory, versions immuables et harvester.",
    requires: ["foundation"],
    aliases: ["definition", "artifacts", "agents"],
    service: "AgentRegistry",
  },
  {
    id: "tools",
    code: "003",
    label: "Outils",
    summary: "Registre d'outils décorés, schémas, scopes, validation, permissions et invocation auditée.",
    requires: ["definitions"],
    aliases: ["tool", "functions", "function-calling"],
    service: "ToolRegistry",
  },
  {
    id: "memory",
    code: "004",
    label: "Mémoire",
    summary: "Mémoire de conversation et long terme, isolation par principal et tenant, rétention.",
    requires: ["tools"],
    aliases: ["memories", "recall", "knowledge"],
    service: "AgentMemory",
  },
  {
    id: "planning",
    code: "005",
    label: "Planification",
    summary: "Boucle d'exécution ReAct bornée : pensée, outil, observation, décision et résultat explicite.",
    requires: ["tools"],
    aliases: ["planner", "react", "runtime"],
    service: "AgentRunner",
  },
  {
    id: "handoff",
    code: "006",
    label: "Délégation d'agents",
    summary: "Passage d'un agent à un autre avec contrat d'entrée, résultat, erreurs et trace.",
    requires: ["planning"],
    aliases: ["handoff", "handover", "routing"],
    service: "AgentRunner",
  },
  {
    id: "identity",
    code: "007",
    label: "Identité",
    summary: "Principal d'agent, propriétaire, scopes, budget, tenant et statut d'activation.",
    requires: ["definitions"],
    aliases: ["principal", "identity"],
    service: "IdentityService",
  },
  {
    id: "delegation",
    code: "008",
    label: "Délégation d'autorité",
    summary: "On-behalf-of, consentement, expiration des scopes et limites d'usage.",
    requires: ["identity"],
    aliases: ["on-behalf-of", "obo", "consent"],
    service: "IdentityService",
  },
  {
    id: "human-in-the-loop",
    code: "009",
    label: "Approbations humaines",
    summary: "Suspension d'exécution, demande d'approbation, expiration, décision traçable et reprise.",
    requires: ["planning"],
    aliases: ["approval", "approvals", "hitl"],
    service: "ApprovalService",
  },
  {
    id: "mcp-client",
    code: "010",
    label: "Client MCP",
    summary: "Consommation de serveurs MCP externes avec scopes, quotas et audit.",
    requires: ["tools"],
    aliases: ["mcp"],
    service: null,
  },
  {
    id: "mcp-server",
    code: "011",
    label: "Serveur MCP",
    summary: "Exposition des agents comme outils MCP avec schémas et permissions.",
    requires: ["definitions"],
    aliases: ["mcp-tools"],
    service: null,
  },
  {
    id: "sandbox",
    code: "012",
    label: "Bac à sable",
    summary: "Permissions d'outils, listes de refus, budgets de tokens et d'exécution, arrêt d'urgence.",
    requires: ["identity"],
    aliases: ["permissions", "guard", "kill-switch"],
    service: "SandboxService",
  },
  {
    id: "traces",
    code: "013",
    label: "Traces et replay",
    summary: "Timeline horodatée, tokens, coût, outils, décisions, masquage et replay des exécutions.",
    requires: ["planning"],
    aliases: ["trace", "timeline", "replay"],
    service: "TraceService",
  },
  {
    id: "evals",
    code: "014",
    label: "Évaluations",
    summary: "Scénarios, scores, coûts et portes de non-régression des trajectoires.",
    requires: ["traces"],
    aliases: ["evaluation", "benchmark", "scenarios"],
    service: "EvalService",
  },
]

export const CAPABILITY_BY_ID: Readonly<Record<CapabilityId, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.id, definition]),
) as Record<CapabilityId, CapabilityDefinition>

export const CAPABILITY_BY_CODE: Readonly<Record<string, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.code, definition]),
) as Record<string, CapabilityDefinition>

/** Capabilities with a working implementation in this revision. */
export const IMPLEMENTED_CAPABILITIES: readonly CapabilityId[] = [
  "foundation",
  "definitions",
  "tools",
  "memory",
  "planning",
  "identity",
  "human-in-the-loop",
  "sandbox",
  "traces",
  "evals",
]

// ---------------------------------------------------------------------------
// Scalar helpers
// ---------------------------------------------------------------------------

export type JsonValue = string | number | boolean | null | JsonValue[] | {[key: string]: JsonValue}
export type JsonObject = Record<string, JsonValue>

export interface BaseRecord {
  id: string
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type AgentMode = "single" | "multi"
export type PlanningStrategy = "react" | "plan-execute" | "router" | "supervisor"
export type ApprovalExpiry = "cancel" | "escalate"

export interface AgentsConfig {
  mode: AgentMode
  capabilities: CapabilityId[]
  defaultModel: string
  planning: {
    strategy: PlanningStrategy
    maxSteps: number
    maxToolCalls: number
    timeoutMs: number
  }
  budget: {
    maxTokens?: number
    maxCost?: number
    currency: string
  }
  approval: {
    requiredFor: string[]
    ttlSeconds: number
    onExpiry: ApprovalExpiry
  }
  sandbox: {
    allowedScopes: string[]
    deniedTools: string[]
    maxConcurrency: number
  }
  memory: {
    enabled: boolean
    longTerm: boolean
    maxRecords: number
    ttlDays: number
  }
  traces: {
    enabled: boolean
    redact: boolean
    retentionDays: number
    captureRaw: boolean
  }
  evals: {
    datasetDir: string
    threshold: number
    gate: boolean
  }
  mcp: {
    client: {servers: string[]; timeoutMs: number}
    server: {enabled: boolean; scopes: string[]}
  }
  tools: {
    autoDiscover: boolean
    allowExternal: boolean
    requireScopes: boolean
  }
  persistence: {
    orm: string | null
    directory: string
    dialect: string
  }
}

export type AgentsConfigInput = Partial<Omit<AgentsConfig, "capabilities">> & {
  capabilities?: CapabilityInput[]
  [key: string]: unknown
}

// ---------------------------------------------------------------------------
// Agents, versions and identity
// ---------------------------------------------------------------------------

export type AgentStatus = "draft" | "active" | "retired"
export type AgentRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled"
  | "budget_exhausted"

export interface AgentBudget {
  maxSteps?: number
  maxToolCalls?: number
  maxTokens?: number
  maxCost?: number
  currency?: string
  timeoutMs?: number
}

export interface AgentApprovalPolicy {
  requiredFor: string[]
  ttlSeconds?: number
  onExpiry?: ApprovalExpiry
}

export interface AgentDefinition extends BaseRecord {
  name: string
  description: string
  instructions: string
  model: string
  version: number
  status: AgentStatus
  tools: string[]
  memory: {conversation: boolean; longTerm: boolean}
  planning: {strategy: PlanningStrategy; maxSteps: number; maxToolCalls: number; timeoutMs: number}
  budget: AgentBudget
  approval: AgentApprovalPolicy
  scopes: string[]
  ownerId?: string | null
  tenantId?: string | null
  source?: string | null
  metadata?: JsonObject
}

export interface AgentDefinitionInput {
  name: string
  description?: string
  instructions?: string
  model?: string
  status?: AgentStatus
  tools?: string[]
  memory?: Partial<AgentDefinition["memory"]>
  planning?: Partial<AgentDefinition["planning"]>
  budget?: AgentBudget
  approval?: Partial<AgentApprovalPolicy>
  scopes?: string[]
  ownerId?: string | null
  tenantId?: string | null
  source?: string | null
  metadata?: JsonObject
}

export interface AgentVersion extends BaseRecord {
  agentId: string
  name: string
  version: number
  status: AgentStatus
  snapshot: AgentDefinition
  hash: string
  publishedAt?: string | null
  publishedBy?: string | null
}

export type IdentityStatus = "active" | "suspended" | "revoked"

export interface AgentIdentity extends BaseRecord {
  agentId: string
  principalId: string
  ownerId: string
  tenantId?: string | null
  scopes: string[]
  budget: AgentBudget
  status: IdentityStatus
  expiresAt?: string | null
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

export type ToolSource = "code" | "decorator" | "mcp" | "controller" | "openapi" | "external"

export interface ToolContext {
  runId: string
  agentId: string
  agentName: string
  principalId?: string | null
  tenantId?: string | null
  actorId?: string | null
  correlationId?: string | null
  scopes: string[]
}

export type ToolHandler = (input: any, context: ToolContext) => unknown | Promise<unknown>

export interface ToolDefinition extends BaseRecord {
  name: string
  description: string
  inputSchema: JsonObject
  outputSchema?: JsonObject
  scopes: string[]
  sensitive: boolean
  source: ToolSource
  enabled: boolean
  timeoutMs?: number
  metadata?: JsonObject
}

export interface ToolRegistration {
  name: string
  description?: string
  inputSchema?: JsonObject
  outputSchema?: JsonObject
  scopes?: string[]
  sensitive?: boolean
  source?: ToolSource
  enabled?: boolean
  timeoutMs?: number
  handler?: ToolHandler
  metadata?: JsonObject
}

export type ToolInvocationStatus = "requested" | "approved" | "denied" | "completed" | "failed" | "timeout"
export type ToolDecision = "allowed" | "denied" | "approval_required"

export interface ToolInvocation extends BaseRecord {
  runId: string
  stepId?: string | null
  toolName: string
  args: JsonObject
  result?: JsonValue
  error?: string | null
  status: ToolInvocationStatus
  scopes: string[]
  decision: ToolDecision
  durationMs: number
  tenantId?: string | null
}

// ---------------------------------------------------------------------------
// Runs, steps and traces
// ---------------------------------------------------------------------------

export type AgentStepType =
  | "thought"
  | "tool"
  | "observation"
  | "decision"
  | "approval"
  | "handoff"
  | "final"
  | "error"

export interface AgentStep extends BaseRecord {
  runId: string
  index: number
  type: AgentStepType
  content: string
  toolName?: string | null
  toolArgs?: JsonObject | null
  toolResult?: JsonValue
  decision?: ToolDecision | null
  durationMs: number
  tokens: number
  cost: number
  tenantId?: string | null
}

export interface AgentRun extends BaseRecord {
  agentId: string
  agentName: string
  agentVersion: number
  goal: string
  input: JsonObject
  status: AgentRunStatus
  result?: string | null
  error?: string | null
  errorCode?: string | null
  tokens: number
  cost: number
  currency: string
  stepCount: number
  toolCallCount: number
  principalId?: string | null
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  traceId: string
  idempotencyKey?: string | null
  startedAt: string
  endedAt?: string | null
}

export interface AgentRunOptions {
  goal: string
  input?: JsonObject
  principalId?: string | null
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  scopes?: string[]
  idempotencyKey?: string | null
  model?: AgentModel
  budget?: AgentBudget
}

export interface AgentRunResult {
  run: AgentRun
  steps: AgentStep[]
  trace?: AgentTrace | null
  approval?: ApprovalRequest | null
  result?: string | null
}

export interface AgentTrace extends BaseRecord {
  runId: string
  agentId: string
  agentVersion: number
  status: AgentRunStatus
  steps: AgentStep[]
  redacted: boolean
  tokens: number
  cost: number
  tenantId?: string | null
}

export interface AgentReplay extends BaseRecord {
  runId: string
  agentId: string
  agentVersion: number
  replayedAt: string
  differences: string[]
  trace: AgentTrace
}

// ---------------------------------------------------------------------------
// Memory and approvals
// ---------------------------------------------------------------------------

export type MemoryScope = "conversation" | "long-term"

export interface MemoryRecord extends BaseRecord {
  agentId: string
  scope: MemoryScope
  key: string
  content: JsonValue
  principalId?: string | null
  tenantId?: string | null
  expiresAt?: string | null
  metadata?: JsonObject
}

export interface MemoryInput {
  agentId: string
  scope?: MemoryScope
  key: string
  content: JsonValue
  principalId?: string | null
  tenantId?: string | null
  ttlDays?: number
  metadata?: JsonObject
}

export interface MemoryQuery {
  agentId: string
  scope?: MemoryScope
  key?: string
  principalId?: string | null
  tenantId?: string | null
  limit?: number
}

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired"

export interface ApprovalRequest extends BaseRecord {
  runId: string
  agentId: string
  stepId?: string | null
  toolName: string
  args: JsonObject
  status: ApprovalStatus
  requestedBy?: string | null
  requestedAt: string
  expiresAt: string
  decidedBy?: string | null
  decidedAt?: string | null
  reason?: string | null
  tenantId?: string | null
}

export interface ApprovalDecision {
  decision: "approved" | "denied"
  decidedBy?: string | null
  reason?: string | null
  tenantId?: string | null
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export interface AgentScenario {
  name: string
  goal: string
  input?: JsonObject
  expected?: string
  tools?: string[]
  principalId?: string | null
  tenantId?: string | null
}

export interface AgentEvalResult {
  scenario: string
  status: "passed" | "failed" | "error"
  answer?: string | null
  expected?: string | null
  score: number
  tokens: number
  cost: number
  durationMs: number
  error?: string | null
}

export interface AgentEvalRun extends BaseRecord {
  agentId: string
  agentVersion: number
  status: "passed" | "failed" | "error"
  score: number
  results: AgentEvalResult[]
  tokens: number
  cost: number
  startedAt: string
  endedAt?: string | null
  tenantId?: string | null
}

// ---------------------------------------------------------------------------
// Model abstraction (provider-agnostic; @raiton/ai adapts to this contract)
// ---------------------------------------------------------------------------

export interface AgentModelMessage {
  role: "system" | "user" | "assistant" | "tool"
  content: string
  toolName?: string
}

export interface AgentModelTool {
  name: string
  description: string
  inputSchema: JsonObject
}

export interface AgentModelRequest {
  runId: string
  agent: AgentDefinition
  goal: string
  messages: AgentModelMessage[]
  tools: AgentModelTool[]
  step: number
  maxSteps: number
}

export interface AgentModelResponse {
  thought?: string
  toolCall?: {name: string; arguments: JsonObject}
  final?: string
  tokens?: number
  cost?: number
}

export interface AgentModel {
  readonly name: string
  complete(request: AgentModelRequest): Promise<AgentModelResponse>
}

export interface AgentModelScriptEntry extends AgentModelResponse {}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export interface RepositoryQuery {
  limit?: number
  offset?: number
  orderBy?: string
  order?: "asc" | "desc"
}

export interface Repository<T extends BaseRecord> {
  findById(id: string): Promise<T | null>
  findOne(where: Partial<T>): Promise<T | null>
  findMany(where?: Partial<T>, query?: RepositoryQuery): Promise<T[]>
  count(where?: Partial<T>): Promise<number>
  create(data: Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id" | "createdAt" | "updatedAt">>): Promise<T>
  update(id: string, patch: Partial<T>): Promise<T | null>
  delete(id: string): Promise<boolean>
  clear(): Promise<void>
}

export interface AgentsAdapter {
  readonly name: string
  readonly capabilities: CapabilityId[]
  readonly agents: Repository<AgentDefinition>
  readonly versions: Repository<AgentVersion>
  readonly runs: Repository<AgentRun>
  readonly steps: Repository<AgentStep>
  readonly tools: Repository<ToolDefinition>
  readonly invocations: Repository<ToolInvocation>
  readonly memories: Repository<MemoryRecord>
  readonly approvals: Repository<ApprovalRequest>
  readonly identities: Repository<AgentIdentity>
  readonly traces: Repository<AgentTrace>
  readonly replays: Repository<AgentReplay>
  readonly evals: Repository<AgentEvalRun>
  transaction<T>(fn: (adapter: AgentsAdapter) => Promise<T>): Promise<T>
}

// ---------------------------------------------------------------------------
// Health and diagnostics
// ---------------------------------------------------------------------------

export interface HealthCheck {
  name: string
  status: "pass" | "warn" | "fail"
  message: string
  remediation?: string
}

export interface AgentsHealthReport {
  status: "healthy" | "degraded" | "unhealthy"
  mode: AgentMode
  adapter: string
  capabilities: CapabilityId[]
  contractVersion: string
  migrations: {applied: number; pending: string[]}
  agents: {total: number; active: number}
  checks: HealthCheck[]
}

// ---------------------------------------------------------------------------
// Runtime context
// ---------------------------------------------------------------------------

export interface AgentContext {
  principalId?: string | null
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  scopes?: string[]
}

export interface AgentEventMetadata {
  tenantId?: string | null
  actorId?: string | null
  correlationId?: string | null
}
