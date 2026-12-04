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
    service: "HandoffService",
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
    service: "DelegationService",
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
    service: "McpClientService",
  },
  {
    id: "mcp-server",
    code: "011",
    label: "Serveur MCP",
    summary: "Exposition des agents comme outils MCP avec schémas et permissions.",
    requires: ["definitions"],
    aliases: ["mcp-tools"],
    service: "McpServerService",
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
  "handoff",
  "identity",
  "delegation",
  "human-in-the-loop",
  "mcp-client",
  "mcp-server",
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
export type PromptInjectionPolicy = "off" | "flag" | "block"

export type BackpressurePolicy = "reject" | "queue"

export interface QuotaConfig {
  enabled: boolean
  tenantPerMinute: number
  agentPerMinute: number
  toolPerMinute: number
  maxConcurrentPerTenant: number
  maxConcurrentPerAgent: number
  backpressure: BackpressurePolicy
  queueTimeoutMs: number
}

export interface ObservabilityAlertsConfig {
  failureRate: number
  cost: number
  expiredApprovals: number
  activeKillSwitches: number
}

export interface ObservabilityConfig {
  enabled: boolean
  sampleRate: number
  /** Allowed structured log fields; anything else is dropped. */
  logFields: string[]
  maxLabelCardinality: number
  alerts: ObservabilityAlertsConfig
}

export type SizeLimitCategory =
  | "goal"
  | "input"
  | "toolArguments"
  | "toolResult"
  | "stepContent"
  | "memoryContext"
  | "approvalReason"

export interface SizeLimitsConfig {
  goal: number
  input: number
  toolArguments: number
  toolResult: number
  stepContent: number
  memoryContext: number
  approvalReason: number
}

export type DataClassification = "public" | "internal" | "confidential" | "personal" | "secret"

export type RetentionEntity =
  | "agents"
  | "versions"
  | "runs"
  | "steps"
  | "traces"
  | "invocations"
  | "memories"
  | "approvals"
  | "replays"
  | "evals"
  | "handoffs"
  | "delegations"
  | "audits"

export interface GovernanceConfig {
  enabled: boolean
  retentionDays: Record<RetentionEntity, number>
  legalHold: boolean
  dsrOwner: string
  residency: string
  residencyByTenant?: Record<string, string>
  anonymizePrefix: string
  hooks: {
    vault: boolean
    compliance: boolean
  }
}

export interface JobsConfig {
  enabled: boolean
  maxAttempts: number
  retryDelayMs: number
  deduplication: boolean
  deadLetter: boolean
}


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
    allowSelfApproval: boolean
    /** Number of distinct approvers required to approve one action. */
    quorum: number
  }
  handoff: {
    maxDepth: number
    budgetMode: HandoffBudgetMode
    allowedTargets: string[]
    failureOwner: HandoffFailureOwner
  }
  delegation: {
    enabled: boolean
    ttlSeconds: number
    audience: string
    issuer: string
    singleUse: boolean
  }
  sandbox: {
    allowedScopes: string[]
    deniedTools: string[]
    maxConcurrency: number
  }
  quotas: QuotaConfig
  observability: ObservabilityConfig
  limits: SizeLimitsConfig
  governance: GovernanceConfig
  jobs: JobsConfig
  memory: {
    enabled: boolean
    longTerm: boolean
    maxRecords: number
    maxTokens?: number
    ttlDays: number
  }
  traces: {
    enabled: boolean
    redact: boolean
    retentionDays: number
    captureRaw: boolean
    maxSteps: number
  }
  evals: {
    datasetDir: string
    threshold: number
    gate: boolean
    requireBaseline: boolean
    regressionTolerance: number
  }
  mcp: {
    client: {
      servers: string[]
      timeoutMs: number
      allowedTransports: McpTransportKind[]
      quotaPerMinute: number
      schemaPolicy: McpSchemaPolicy
    }
    server: {
      enabled: boolean
      scopes: string[]
      rateLimitPerMinute: number
    }
  }
  tools: {
    autoDiscover: boolean
    allowExternal: boolean
    requireScopes: boolean
    promptInjection: PromptInjectionPolicy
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
  quorum?: number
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
  version?: string
  hash?: string
  egress?: string[]
  /** Reserved before the tool runs so the budget is never overshot silently. */
  estimatedTokens?: number
  estimatedCost?: number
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
  version?: string
  egress?: string[]
  estimatedTokens?: number
  estimatedCost?: number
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
  /** True when the recorded content was truncated by a configured size cap. */
  truncated?: boolean
  originalLength?: number | null
  /** Hash of the original (pre-truncation) content, for audit and replay. */
  contentHash?: string | null
  /** Size cap category that applied to this step. */
  limitCategory?: SizeLimitCategory | null
}

/** Effective hard limits captured when a run starts and reused on resume. */
export interface AgentRunLimits {
  maxSteps: number
  maxToolCalls: number
  timeoutMs: number
  maxTokens?: number
  maxCost?: number
  maxTraceSteps: number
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
  /** Model turns; this is the unit of `maxSteps`, distinct from trace lines. */
  turnCount?: number
  principalId?: string | null
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  traceId: string
  /** W3C Trace Context trace-id (32 hex chars), distinct from the internal trace record id. */
  w3cTraceId?: string | null
  spanId?: string | null
  traceparent?: string | null
  traceSampled?: boolean | null
  idempotencyKey?: string | null
  payloadHash?: string | null
  parentRunId?: string | null
  rootRunId?: string | null
  handoffDepth?: number
  ancestry?: string[]
  handoffTokens?: number
  handoffCost?: number
  toolHashes?: Record<string, string>
  /** Optimistic concurrency token. Every writer increments it through CAS. */
  revision?: number
  leaseOwner?: string | null
  leaseExpiresAt?: string | null
  heartbeatAt?: string | null
  /** Active execution time only; approval waiting time is excluded. */
  activeMs?: number
  limits?: AgentRunLimits
  startedAt: string
  endedAt?: string | null
}

export interface ReplayExecution {
  mode: "strict" | "live"
  trace: AgentTrace
  toolResults: Record<string, JsonValue[]>
  pinned: ReplayPin
  prefixSteps?: Record<string, AgentStep[][]>
}

export interface AgentRunOptions {
  goal: string
  input?: JsonObject
  principalId?: string | null
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  /** Incoming W3C Trace Context header; a new one is generated when absent. */
  traceparent?: string | null
  scopes?: string[]
  idempotencyKey?: string | null
  model?: AgentModel
  budget?: AgentBudget
  parentRunId?: string | null
  rootRunId?: string | null
  handoffDepth?: number
  ancestry?: string[]
  delegationToken?: string | null
  replay?: ReplayExecution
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
  /** Append-only trace revision, strictly increasing per run. */
  version?: number
  previousTraceId?: string | null
  contentHash?: string | null
  agentId: string
  agentVersion: number
  status: AgentRunStatus
  steps: AgentStep[]
  redacted: boolean
  tokens: number
  cost: number
  model?: string | null
  toolHashes?: Record<string, string>
  tenantId?: string | null
}

export type ReplayMode = "strict" | "live"
export type ReplayStatus = "matched" | "diverged"

export interface ReplayPin {
  agentVersion: number
  model?: string | null
  tools?: Record<string, string>
}

export interface ReplayDifference {
  kind: string
  path: string
  expected?: unknown
  actual?: unknown
  explanation?: string
}

export interface AgentReplay extends BaseRecord {
  runId: string
  agentId: string
  agentVersion: number
  replayedAt: string
  mode?: ReplayMode
  status?: ReplayStatus
  pinned?: ReplayPin
  manifest?: string[]
  differences: string[]
  details?: ReplayDifference[]
  trace: AgentTrace
}

// ---------------------------------------------------------------------------
// Handoff and delegation
// ---------------------------------------------------------------------------

export type HandoffBudgetMode = "transfer" | "share"
export type HandoffFailureOwner = "parent" | "child"
export type HandoffStatus = "completed" | "failed" | "cancelled" | "budget_exhausted"

export interface AgentHandoff extends BaseRecord {
  parentRunId: string
  childRunId: string
  parentAgentId: string
  parentAgentVersion: number
  targetAgentId: string
  targetAgentVersion: number
  depth: number
  budgetMode: HandoffBudgetMode
  budget: AgentBudget
  failureOwner: HandoffFailureOwner
  status: HandoffStatus
  result?: string | null
  error?: string | null
  tenantId?: string | null
}

export type DelegationStatus = "issued" | "consumed" | "revoked" | "expired"

export interface DelegationTokenRecord extends BaseRecord {
  jti: string
  tokenHash: string
  issuer: string
  subjectId: string
  actorId?: string | null
  agentId?: string | null
  audience: string
  scopes: string[]
  issuedAt: string
  expiresAt: string
  consumedAt?: string | null
  revokedAt?: string | null
  status: DelegationStatus
  parentJti?: string | null
  tenantId?: string | null
}

// ---------------------------------------------------------------------------
// MCP
// ---------------------------------------------------------------------------

export type McpTransportKind = "memory" | "http" | "sse" | "stdio"
export type McpSchemaPolicy = "block" | "allow"

export interface McpServerRegistration extends BaseRecord {
  name: string
  description: string
  transport: McpTransportKind
  endpoint?: string | null
  trusted: boolean
  allowedTools: string[]
  sensitiveTools: string[]
  scopes: string[]
  quotaPerMinute: number
  timeoutMs?: number | null
  schemaPolicy: McpSchemaPolicy
  tenantId?: string | null
  metadata?: JsonObject
}

export interface McpToolSnapshot extends BaseRecord {
  serverId: string
  serverName: string
  toolName: string
  description: string
  inputSchema: JsonObject
  outputSchema?: JsonObject
  schemaHash: string
  version?: string | null
  tenantId?: string | null
}

export interface McpToolDescriptor {
  name: string
  description?: string
  inputSchema: JsonObject
  outputSchema?: JsonObject
  version?: string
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

export interface ApprovalDecisionEntry {
  decidedBy: string
  decision: "approved" | "denied"
  decidedAt: string
  reason?: string | null
}

export interface ApprovalRequest extends BaseRecord {
  runId: string
  agentId: string
  agentVersion?: number | null
  stepId?: string | null
  toolName: string
  toolVersion?: string | null
  toolHash?: string | null
  schemaHash?: string | null
  argsHash?: string | null
  args: JsonObject
  status: ApprovalStatus
  requestedBy?: string | null
  requestedAt: string
  expiresAt: string
  decidedBy?: string | null
  decidedAt?: string | null
  reason?: string | null
  tenantId?: string | null
  /** Distinct approvers required; 1 by default. */
  quorum?: number
  /** Append-only decision entries; a denial is immediate. */
  decisions?: ApprovalDecisionEntry[]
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

export type EvalExpectation =
  | string
  | {
      exact?: string
      contains?: string
      regex?: string
      tool?: string
      absentTool?: string
    }

export interface AgentScenario {
  name: string
  goal: string
  input?: JsonObject
  expected?: string
  expectation?: EvalExpectation
  tools?: string[]
  absentTools?: string[]
  critical?: boolean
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
  critical?: boolean
  matcher?: string | null
}

export interface EvalDatasetInfo {
  id: string
  version: string
  hash: string
  classification: DataClassification
}

export interface AgentEvalComparison {
  baselineId: string
  scoreDelta: number
  costDelta: number
  latencyDeltaMs: number
  regressions: string[]
  threshold: number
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
  dataset?: EvalDatasetInfo | null
  baselineId?: string | null
  comparison?: AgentEvalComparison | null
  reportHash?: string | null
}

export interface AgentEvalBaseline extends BaseRecord {
  agentId: string
  agentVersion: number
  dataset: EvalDatasetInfo
  score: number
  tokens: number
  cost: number
  latencyMs: number
  results: Array<{
    scenario: string
    score: number
    status: AgentEvalResult["status"]
    critical: boolean
    durationMs: number
    cost: number
  }>
  publishedAt: string
  publishedBy?: string | null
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

export interface AgentModelEstimate {
  tokens?: number
  cost?: number
}

export interface AgentModel {
  readonly name: string
  /** Optional conservative estimate reserved before the paid call. */
  estimate?(request: AgentModelRequest): AgentModelEstimate
  complete(request: AgentModelRequest): Promise<AgentModelResponse>
}

export interface AgentModelScriptEntry extends AgentModelResponse {}

// ---------------------------------------------------------------------------
// Audit, governance, observability and asynchronous jobs
// ---------------------------------------------------------------------------

export interface AuditRecord extends BaseRecord {
  sequence: number
  tenantId?: string | null
  actorId?: string | null
  action: string
  subjectType: string
  subjectId?: string | null
  outcome: "success" | "failure" | "refused"
  payloadHash: string
  metadata?: JsonObject
  previousHash: string
  hash: string
}

export type LegalHoldScope = "tenant" | "principal" | "agent" | "run" | "all"

export interface LegalHoldRecord extends BaseRecord {
  scope: LegalHoldScope
  targetId?: string | null
  tenantId?: string | null
  principalId?: string | null
  reason: string
  createdBy?: string | null
  releasedAt?: string | null
  releasedBy?: string | null
}

export type DsrKind = "export" | "anonymize" | "delete"
export type DsrStatus = "completed" | "refused" | "failed"

export interface DsrProof {
  entity: string
  deleted: number
  anonymized: number
  retained: number
}

export interface DsrRequestRecord extends BaseRecord {
  kind: DsrKind
  tenantId?: string | null
  principalId: string
  status: DsrStatus
  requestedBy?: string | null
  proof: DsrProof[]
  hash: string
  reason?: string | null
}

export type OutboxStatus = "pending" | "dispatched" | "failed" | "dead_letter"

export interface OutboxRecord extends BaseRecord {
  topic: string
  deduplicationKey?: string | null
  payload: JsonObject
  status: OutboxStatus
  attempts: number
  maxAttempts: number
  availableAt: string
  lastError?: string | null
  dispatchedAt?: string | null
  tenantId?: string | null
  correlationId?: string | null
}

export interface DurableKillSwitchRecord extends BaseRecord {
  target: string
  scope: "organization" | "tenant" | "actor" | "agent"
  reason: string
  activatedAt: string
  activatedBy?: string | null
  releasedAt?: string | null
  releasedBy?: string | null
  proofHash: string
  tenantId?: string | null
}

export interface MetricPoint {
  name: string
  type: "counter" | "histogram" | "gauge"
  value: number
  labels: Record<string, string>
  at: string
}

export interface SpanContext {
  traceId: string
  spanId: string
  parentSpanId?: string | null
  sampled: boolean
  traceparent: string
}

export interface AlertRecord {
  name: string
  status: "ok" | "firing"
  value: number
  threshold: number
  message: string
  remediation: string
}

export type AdapterOperation =
  | "findById"
  | "findOne"
  | "findMany"
  | "count"
  | "create"
  | "update"
  | "compareAndSwap"
  | "findOrCreate"
  | "delete"
  | "clear"
  | "transaction"

export interface AdapterOperationMatrix {
  entities: Record<string, AdapterOperation[]>
  uniqueConstraints: string[][]
  isolation: string
  transactional: boolean
}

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
  /** Atomic compare-and-swap on `revision`; required for single-writer runs. */
  compareAndSwap?(id: string, expectedRevision: number, patch: Partial<T>): Promise<T | null>
  /** Atomic uniqueness guard for idempotency keys. */
  findOrCreate?(where: Partial<T>, data: Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id" | "createdAt" | "updatedAt">>): Promise<{record: T; created: boolean}>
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
  readonly handoffs: Repository<AgentHandoff>
  readonly delegations: Repository<DelegationTokenRecord>
  readonly mcpServers: Repository<McpServerRegistration>
  readonly mcpTools: Repository<McpToolSnapshot>
  /** Optional on legacy adapters; the module falls back to a memory repository. */
  readonly audits?: Repository<AuditRecord>
  readonly legalHolds?: Repository<LegalHoldRecord>
  readonly dsrRequests?: Repository<DsrRequestRecord>
  readonly evalBaselines?: Repository<AgentEvalBaseline>
  readonly outbox?: Repository<OutboxRecord>
  readonly killSwitches?: Repository<DurableKillSwitchRecord>
  /** Declared operations per entity; required to fail closed before the first query. */
  readonly operations?: AdapterOperationMatrix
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
  diagnostics?: {
    model: string
    observability: "enabled" | "disabled"
    quotas: Record<string, {used: number; limit: number}>
    killSwitches: number
    legalHolds: number
    audit: {valid: boolean; records: number}
    packages: string[]
    adapterOperations: AdapterOperationMatrix | null
  }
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
