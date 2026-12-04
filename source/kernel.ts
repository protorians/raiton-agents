import type {
  AgentContext,
  AgentDefinition,
  AgentDefinitionInput,
  AgentEvalRun,
  AgentModel,
  AgentReplay,
  AgentRunOptions,
  AgentRunResult,
  AgentScenario,
  AgentsAdapter,
  AgentsConfig,
  AgentsConfigInput,
  AgentsHealthReport,
  AlertRecord,
  ApprovalDecision,
  HealthCheck,
  JsonObject,
  McpServerRegistration,
  McpToolSnapshot,
  ReplayMode,
} from "./types.ts"
import {CONTRACT_VERSION, RAITON_SUPPORTED_RANGE, resolveAgentsConfig, validateCapabilityComposition} from "./config.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {MemoryAgentsAdapter} from "./adapters/memory.ts"
import {AgentRegistry} from "./registry.ts"
import {ToolRegistry} from "./tools.ts"
import {AgentMemory} from "./memory.ts"
import {ApprovalService} from "./approvals.ts"
import {IdentityService, SandboxService} from "./identity.ts"
import {TraceService} from "./traces.ts"
import {EvalService, type EvalRunOptions} from "./evals.ts"
import {AgentRunner} from "./runner.ts"
import {AgentEventPublisher, AGENT_EVENTS, type AgentLifecycleEvent} from "./events.ts"
import type {HarvestedAgent} from "./decorators.ts"
import {DelegationService, type DelegationRequest} from "./delegation.ts"
import {HandoffService, type HandoffOutcome, type HandoffRequest} from "./handoff.ts"
import {McpClientService, type McpClientOptions, type McpTrustInput, type McpTransport} from "./mcp-client.ts"
import {McpServerService, type McpCallContext} from "./mcp-server.ts"
import {ObservabilityService} from "./observability.ts"
import {AuditService} from "./audit.ts"
import {GovernanceService, type GovernanceHooks} from "./governance.ts"
import {QuotaService} from "./quotas.ts"
import {OutboxService} from "./jobs.ts"
import {buildStudioResources, type StudioResource} from "./studio.ts"
import {assertSinglePackage, packageRoots, registerPackage} from "./instance.ts"
import {contractSnapshot} from "./manifest.ts"
import {evaluateReadiness, type ReadinessEvidence, type ReadinessReport} from "./readiness.ts"
import {signingKeyFromEnv} from "./attestation.ts"

registerPackage()

export interface AgentKernelOptions {
  adapter?: AgentsAdapter
  model?: AgentModel
  now?: () => number
  onEvent?: (event: AgentLifecycleEvent) => void
  validateCapabilities?: boolean
  delegationSigningKey?: string | Uint8Array
  mcpTransports?: McpTransport[]
  /** Optional vault/compliance hooks; the module owns policy hooks, not legal policy. */
  governanceHooks?: GovernanceHooks
  /**
   * Trusted context resolver for CQRS/CLI surfaces. Without it, client-provided
   * tenant/principal/actor/scopes are rejected and the run executes with no
   * ambient identity (fail-closed in multi-tenant mode).
   */
  resolveContext?: (payload: Record<string, any>) => AgentContext | Promise<AgentContext>
}

const CLIENT_CONTEXT_FIELDS = ["tenantId", "principalId", "actorId", "scopes"] as const

export class AgentKernel {
  readonly config: AgentsConfig
  readonly adapter: AgentsAdapter
  readonly registry: AgentRegistry
  readonly tools: ToolRegistry
  readonly memory: AgentMemory
  readonly approvals: ApprovalService
  readonly identity: IdentityService
  readonly sandbox: SandboxService
  readonly traces: TraceService
  readonly evals: EvalService
  readonly runner: AgentRunner
  readonly events: AgentEventPublisher
  readonly delegation: DelegationService
  readonly handoffService: HandoffService
  readonly mcpClient: McpClientService
  readonly mcpServer: McpServerService
  readonly observability: ObservabilityService
  readonly audit: AuditService
  readonly governance: GovernanceService
  readonly quotas: QuotaService
  readonly outbox: OutboxService
  readonly jobs: OutboxService
  private readonly now: () => number
  private readonly resolveTrustedContext?: AgentKernelOptions["resolveContext"]

  constructor(config: AgentsConfig, adapter: AgentsAdapter, options: AgentKernelOptions = {}) {
    this.config = config
    this.adapter = adapter
    this.now = options.now ?? (() => Date.now())
    this.resolveTrustedContext = options.resolveContext
    this.observability = new ObservabilityService(config.observability)
    this.audit = new AuditService(adapter, {now: this.now, enabled: config.governance.enabled})
    this.outbox = new OutboxService(adapter, config.jobs, {now: this.now})
    this.jobs = this.outbox
    this.events = new AgentEventPublisher({outbox: config.jobs.enabled ? this.outbox : undefined})
    if (options.onEvent) this.events.onEvent(options.onEvent)
    this.quotas = new QuotaService(config, {now: this.now, audit: this.audit})
    this.governance = new GovernanceService(adapter, config.governance, {
      audit: this.audit,
      hooks: options.governanceHooks,
      now: this.now,
    })
    this.registry = new AgentRegistry(adapter, config)
    this.tools = new ToolRegistry(adapter, config)
    this.memory = new AgentMemory(adapter, config)
    this.approvals = new ApprovalService(adapter, config)
    this.identity = new IdentityService(adapter, config)
    this.sandbox = new SandboxService(config, {
      adapter,
      audit: this.audit,
      now: this.now,
      onKillSwitch: (record, action) => this.observability.gauge("agent.kill_switch.active", action === "activated" ? 1 : 0, {scope: record.scope ?? "agent"}),
    })
    this.traces = new TraceService(adapter, config)
    this.evals = new EvalService(adapter, config, {
      run: (agent, runOptions) => this.runner.run(agent, runOptions),
    })
    this.delegation = new DelegationService(adapter, config, {
      signingKey: options.delegationSigningKey,
      now: this.now,
    })
    this.runner = new AgentRunner({
      adapter,
      config,
      registry: this.registry,
      tools: this.tools,
      memory: this.memory,
      approvals: this.approvals,
      identity: this.identity,
      sandbox: this.sandbox,
      traces: this.traces,
      events: this.events,
      delegation: this.delegation,
      observability: this.observability,
      audit: this.audit,
      quotas: this.quotas,
      model: options.model,
      now: this.now,
    })
    this.handoffService = new HandoffService({
      adapter,
      config,
      registry: this.registry,
      traces: this.traces,
      events: this.events,
      now: this.now,
      run: (agent, runOptions) => this.runner.run(agent, runOptions),
    })
    this.runner.setHandoff(this.handoffService)
    const mcpOptions: McpClientOptions = {
      transports: options.mcpTransports ?? [],
      events: this.events,
      now: this.now,
    }
    this.mcpClient = new McpClientService(adapter, config, this.tools, mcpOptions)
    this.mcpServer = new McpServerService(config, {
      run: (agent, runOptions) => this.runner.run(agent, runOptions),
      inspect: (runId, inspectContext) => this.runner.inspect(runId, inspectContext),
      listAgents: filter => this.registry.list({status: filter?.status as any, tenantId: filter?.tenantId}),
      approve: (approvalId, decision) => this.runner.approve(approvalId, decision),
      cancel: (runId, reason, cancelContext) => this.runner.cancel(runId, reason, cancelContext),
      replay: (runId, replayOptions) => this.runner.replay(runId, replayOptions),
      evaluate: (agent, scenarios, evalOptions) => this.evaluate(agent, scenarios, evalOptions),
    }, this.now, this.events)
  }

  validate(): this {
    assertSinglePackage()
    if (this.config.capabilities.includes("foundation") && !this.adapter.capabilities.includes("foundation")) {
      throw new AgentError(AGENT_ERRORS.ADAPTER_INCOMPLETE, {
        capability: "foundation",
        adapter: this.adapter.name,
      })
    }
    for (const capability of this.config.capabilities) {
      if (capability === "foundation") continue
      if (!this.adapter.capabilities.includes(capability)) {
        throw new AgentError(AGENT_ERRORS.ADAPTER_INCOMPLETE, {
          capability,
          adapter: this.adapter.name,
          supported: this.adapter.capabilities,
        })
      }
    }
    this.validateAdapterOperations()
    validateCapabilityComposition(this.config)
    return this
  }

  /** Fail closed before the first query when an adapter is incomplete (FR-052). */
  validateAdapterOperations(): void {
    const missing: string[] = []
    if (typeof this.adapter.transaction !== "function") missing.push("transaction")
    for (const [entity, repo] of Object.entries(this.adapter as Record<string, any>)) {
      if (!repo || typeof repo !== "object" || typeof repo.create !== "function") continue
      for (const operation of ["findById", "findOne", "findMany", "count", "create", "update", "delete", "clear"]) {
        if (typeof repo[operation] !== "function") missing.push(`${entity}.${operation}`)
      }
    }
    if (typeof this.adapter.runs.compareAndSwap !== "function") missing.push("runs.compareAndSwap")
    if (typeof this.adapter.runs.findOrCreate !== "function") missing.push("runs.findOrCreate")
    if (missing.length > 0) {
      throw new AgentError(AGENT_ERRORS.ADAPTER_INCOMPLETE, {
        adapter: this.adapter.name,
        missing,
      })
    }
    const declared = this.adapter.operations
    if (!declared) return
    for (const [entity, operations] of Object.entries(declared.entities)) {
      const repo = (this.adapter as any)[entity]
      if (!repo) continue
      for (const operation of operations) {
        if (typeof repo[operation] !== "function") missing.push(`${entity}.${operation}`)
      }
    }
    if (missing.length > 0) {
      throw new AgentError(AGENT_ERRORS.ADAPTER_INCOMPLETE, {
        adapter: this.adapter.name,
        missing,
      })
    }
  }

  studio(): StudioResource[] {
    return buildStudioResources(this.config)
  }

  manifest(): Record<string, unknown> {
    return contractSnapshot()
  }

  readiness(evidence: ReadinessEvidence = {}, options: {key?: string | null; allowLocalEnvironment?: boolean} = {}): ReadinessReport {
    return evaluateReadiness(evidence, this.config, {
      key: options.key === undefined ? signingKeyFromEnv() : options.key,
      allowLocalEnvironment: options.allowLocalEnvironment ?? false,
    })
  }

  async alerts(): Promise<AlertRecord[]> {    const metrics = this.observability.snapshot().metrics
    const sum = (name: string): number => metrics
      .filter(metric => metric.name === name)
      .reduce((total, metric) => total + metric.value, 0)
    const started = sum("agent.runs.started")
    const failed = sum("agent.runs.failed")
    const cost = sum("agent.run.cost")
    const expired = await this.adapter.approvals.count({status: "expired"} as any)
    const active = (await this.sandbox.listActive()).length
    return this.observability.alerts({
      failureRate: started > 0 ? failed / started : 0,
      cost,
      expiredApprovals: expired,
      activeKillSwitches: active,
    })
  }

  async seed(): Promise<void> {
    // Idempotent by design: definitions, tools and memories are user-owned.
  }

  async pendingMigrations(): Promise<string[]> {
    if (this.adapter.name === "memory") return []
    const count = await this.adapter.agents.count()
    return count === 0 && this.config.capabilities.length > 1 ? ["001-agents-foundation:bootstrap"] : []
  }

  async migrate(): Promise<{applied: string[]}> {
    const pending = await this.pendingMigrations()
    await this.seed()
    return {applied: pending}
  }

  async health(): Promise<AgentsHealthReport> {
    const checks: HealthCheck[] = []
    for (const capability of this.config.capabilities) {
      if (capability === "foundation") continue
      if (!this.adapter.capabilities.includes(capability)) {
        checks.push({
          name: `capability:${capability}`,
          status: "fail",
          message: "Capacité non prise en charge par l'adaptateur",
          remediation: "Régénérer l'adaptateur pour cette capacité.",
        })
      }
    }
    const total = await this.adapter.agents.count()
    const active = await this.adapter.agents.count({status: "active"} as Partial<AgentDefinition>)
    const tools = await this.adapter.tools.count({enabled: true} as any)
    checks.push({name: "contract-version", status: "pass", message: CONTRACT_VERSION})
    checks.push({name: "raiton-range", status: "pass", message: RAITON_SUPPORTED_RANGE})
    checks.push({name: "adapter", status: "pass", message: this.adapter.name})
    checks.push({name: "tools", status: tools === 0 ? "warn" : "pass", message: `${tools} outil(s) actif(s)`})
    const pending = await this.pendingMigrations()
    checks.push(pending.length
      ? {name: "migrations", status: "warn", message: `${pending.length} migration(s) en attente`, remediation: "Exécuter `raiton agent migrate apply`."}
      : {name: "migrations", status: "pass", message: "Aucune migration en attente"})
    if (total === 0) {
      checks.push({name: "agents", status: "warn", message: "Aucun agent défini", remediation: "Créer un artifact avec `raiton agent new`."})
    } else {
      checks.push({name: "agents", status: "pass", message: `${total} agent(s), ${active} actif(s)`})
    }
    const modelName = this.runner.model?.name ?? "unknown"
    checks.push({name: "model-provider", status: modelName ? "pass" : "fail", message: modelName, remediation: "Configurer un AgentModel ou activer le modèle fake."})
    checks.push({
      name: "observability",
      status: this.config.observability.enabled ? "pass" : "warn",
      message: this.config.observability.enabled ? `activée (échantillonnage ${this.config.observability.sampleRate})` : "désactivée",
      remediation: "Activer observability.enabled pour les métriques et spans W3C.",
    })
    const quota = this.quotas.snapshot()
    checks.push({
      name: "quotas",
      status: quota.active >= quota.maxConcurrency ? "warn" : "pass",
      message: `${quota.active}/${quota.maxConcurrency} run(s) concurrent(s)`,
      remediation: "Réduire la charge ou relever sandbox.maxConcurrency explicitement.",
    })
    const activeSwitches = await this.sandbox.listActive()
    checks.push({
      name: "kill-switches",
      status: activeSwitches.length > 0 ? "warn" : "pass",
      message: `${activeSwitches.length} kill switch actif(s)`,
      remediation: "Vérifier l'incident puis lever explicitement l'arrêt d'urgence.",
    })
    const holds = await this.governance.listHolds()
    checks.push({
      name: "legal-holds",
      status: holds.some(hold => !hold.releasedAt) ? "warn" : "pass",
      message: `${holds.filter(hold => !hold.releasedAt).length} legal hold actif(s)`,
      remediation: "Les purges sont bloquées : vérifier la politique de rétention.",
    })
    const audit = await this.audit.verify()
    checks.push({
      name: "audit-chain",
      status: audit.valid ? "pass" : "fail",
      message: audit.valid ? `${audit.records} preuve(s), tête ${audit.head.slice(0, 12)}…` : `chaîne rompue à ${audit.brokenAt}`,
      remediation: "Restaurer les écritures d'audit ou ouvrir un incident.",
    })
    const firing = (await this.alerts()).filter(alert => alert.status === "firing")
    checks.push({
      name: "alerts",
      status: firing.length > 0 ? "warn" : "pass",
      message: firing.length > 0 ? `${firing.length} alerte(s) active(s) : ${firing.map(alert => alert.name).join(", ")}` : "Aucune alerte active",
      remediation: "Inspecter les seuils observability.alerts et les runs concernés.",
    })
    const packages = packageRoots()
    checks.push({
      name: "package-instance",
      status: packages.length > 1 ? "fail" : "pass",
      message: packages.length > 1 ? `${packages.length} copies physiques détectées` : "instance unique",
      remediation: "Dédupliquer @raiton/agents dans le graphe de dépendances.",
    })
    const status = checks.some(check => check.status === "fail")
      ? "unhealthy"
      : checks.some(check => check.status === "warn")
        ? "degraded"
        : "healthy"
    return {
      status,
      mode: this.config.mode,
      adapter: this.adapter.name,
      capabilities: this.config.capabilities,
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending},
      agents: {total, active},
      checks,
      diagnostics: {
        model: modelName,
        observability: this.config.observability.enabled ? "enabled" : "disabled",
        quotas: {
          active: {used: quota.active, limit: quota.maxConcurrency},
          ...quota.rates,
        },
        killSwitches: activeSwitches.length,
        legalHolds: holds.filter(hold => !hold.releasedAt).length,
        audit: {valid: audit.valid, records: audit.records},
        packages,
        adapterOperations: this.adapter.operations ?? null,
      },
    }
  }

  async doctor(): Promise<AgentsHealthReport> {
    return this.health()
  }

  /**
   * Resolves the effective context for a semi-trusted surface (CQRS, CLI).
   * Client-supplied identity fields are never trusted: they are either replaced
   * by the configured resolver or rejected with an auditable stable error.
   */
  async resolveContext(payload: Record<string, any> = {}): Promise<AgentContext> {
    if (this.resolveTrustedContext) return this.resolveTrustedContext(payload)
    const attempted = CLIENT_CONTEXT_FIELDS.filter(field => payload[field] !== undefined)
    if (attempted.length > 0) {
      await this.events.publish(AGENT_EVENTS.AgentContextRejected, {
        surface: "cqrs",
        fields: attempted,
        code: AGENT_ERRORS.SCOPE_ESCALATION_BLOCKED.code,
      })
      throw new AgentError(AGENT_ERRORS.SCOPE_ESCALATION_BLOCKED, {
        fields: attempted,
        surface: "cqrs",
      })
    }
    return {
      correlationId: typeof payload.correlationId === "string" ? payload.correlationId : null,
    }
  }

  async defineAgent(input: AgentDefinitionInput): Promise<AgentDefinition> {
    return this.registry.define(input)
  }

  async defineArtifact(module: Record<string, any>, source?: string): Promise<{agents: AgentDefinition[]; harvested: HarvestedAgent[]}> {
    const harvested = this.registry.harvest(module, source)
    const agents: AgentDefinition[] = []
    for (const item of harvested) {
      await this.tools.registerMany(item.tools)
      const definition: AgentDefinitionInput = {
        ...item.definition,
        tools: item.definition.tools ?? item.tools.map(tool => tool.name),
      }
      agents.push(await this.registry.define(definition))
    }
    return {agents, harvested}
  }

  async run(agentOrName: AgentDefinition | string, options: AgentRunOptions): Promise<AgentRunResult> {
    return this.runner.run(agentOrName, options)
  }

  async approve(approvalId: string, decision: ApprovalDecision, options: {context?: AgentContext} = {}): Promise<AgentRunResult> {
    return this.runner.approve(approvalId, decision, options)
  }

  async cancel(runId: string, reason?: string, context?: {tenantId?: string | null}): Promise<AgentRunResult> {
    return this.runner.cancel(runId, reason, context)
  }

  async inspect(runId: string, context?: {tenantId?: string | null}) {
    return this.runner.inspect(runId, context)
  }

  async replay(runId: string, options: {mode?: ReplayMode; model?: AgentModel; context?: {tenantId?: string | null}} = {}): Promise<{
    original: any
    replayed: AgentRunResult
    differences: string[]
    details: any[]
    manifest: string[]
    mode: ReplayMode
    replay: AgentReplay
  }> {
    return this.runner.replay(runId, options)
  }

  async handoff(parentRunId: string, request: Omit<HandoffRequest, "parentRunId">): Promise<HandoffOutcome> {
    return this.runner.handoff(parentRunId, request)
  }

  async delegate(input: DelegationRequest) {
    const issued = await this.delegation.issue(input)
    await this.events.publish(AGENT_EVENTS.AgentDelegationIssued, {
      jti: issued.claims.jti,
      subjectId: issued.claims.sub,
      audience: issued.claims.aud,
      scopes: issued.claims.scope,
      expiresAt: issued.record.expiresAt,
    }, {tenantId: input.tenantId, actorId: input.actorId, correlationId: null})
    return issued
  }

  async revokeDelegation(jti: string) {
    const record = await this.delegation.revoke(jti)
    await this.events.publish(AGENT_EVENTS.AgentDelegationRevoked, {
      jti: record.jti,
      subjectId: record.subjectId,
    }, {tenantId: record.tenantId, actorId: record.actorId})
    return record
  }

  async trustMcpServer(input: McpTrustInput): Promise<McpServerRegistration> {
    return this.mcpClient.trust(input)
  }

  async discoverMcpServer(name: string, context: {tenantId?: string | null} = {}): Promise<McpToolSnapshot[]> {
    const tools = await this.mcpClient.discover(name, context)
    await this.events.publish(AGENT_EVENTS.AgentMcpDiscovered, {
      server: name,
      tools: tools.length,
    }, {tenantId: context.tenantId})
    return tools
  }

  async registerMcpTools(name: string, context: {tenantId?: string | null} = {}): Promise<number> {
    const registered = await this.mcpClient.registerTools(name, context)
    await this.events.publish(AGENT_EVENTS.AgentMcpDiscovered, {
      server: name,
      tools: registered,
    }, {tenantId: context.tenantId})
    return registered
  }

  async mcpCall(name: string, args: JsonObject, context: McpCallContext = {}): Promise<unknown> {
    return this.mcpServer.callTool(name, args, context)
  }

  async evaluate(
    agentOrName: AgentDefinition | string,
    scenarios: AgentScenario[] | unknown,
    options: Partial<EvalRunOptions> & {tenantId?: string | null; gate?: boolean} = {},
  ): Promise<AgentEvalRun> {
    const agent = typeof agentOrName === "string"
      ? await this.registry.get(agentOrName, undefined, options.tenantId ?? null)
      : agentOrName
    const parsed = Array.isArray(scenarios) ? scenarios : this.evals.parseScenarios(scenarios)
    const dataset = this.evals.datasetInfo(scenarios, options.dataset)
    const result = await this.evals.run(agent, parsed, {...options, dataset, tenantId: options.tenantId})
    if (options.gate ?? this.config.evals.gate) this.evals.assertGate(result)
    return result
  }

  async publishEvalBaseline(evaluation: AgentEvalRun, publishedBy?: string | null) {
    const dataset = evaluation.dataset ?? this.evals.datasetInfo([])
    return this.evals.publishBaseline(evaluation, dataset, publishedBy ?? null)
  }

  async listAgents(filter: Parameters<AgentRegistry["list"]>[0] = {}) {
    return this.registry.list(filter)
  }

  async logEvent(name: keyof typeof AGENT_EVENTS, payload: Record<string, unknown>, metadata: Record<string, any> = {}) {
    const definition = AGENT_EVENTS[name]
    if (!definition) return false
    return this.events.publish(definition, payload, metadata)
  }
}

export function createAgentKernel(
  input: AgentsConfigInput | AgentsConfig = {},
  options: AgentKernelOptions = {},
): AgentKernel {
  const isResolved = (value: any): value is AgentsConfig =>
    Boolean(
      value
      && value.planning
      && value.sandbox
      && value.traces
      && value.evals
      && value.handoff
      && value.delegation
      && value.mcp?.client?.allowedTransports
      && value.quotas
      && value.observability
      && value.limits
      && value.governance
      && value.jobs,
    )
  const config = isResolved(input) ? input : resolveAgentsConfig(input)
  const adapter = options.adapter ?? new MemoryAgentsAdapter()
  return new AgentKernel(config, adapter, options).validate()
}

/** Process-wide runtime consumed by CQRS handlers, controllers and the CLI. */
export class AgentRuntime {
  private static _instance: AgentKernel | null = null

  static get current(): AgentKernel | null {
    return this._instance
  }

  static configure(input: AgentsConfigInput | AgentsConfig, options: AgentKernelOptions = {}): AgentKernel {
    const kernel = createAgentKernel(input, options)
    this._instance = kernel
    return kernel
  }

  static use(kernel: AgentKernel): AgentKernel {
    this._instance = kernel
    return kernel
  }

  static require(): AgentKernel {
    if (!this._instance) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {
        hint: "Montez AgentsPlugin ou appelez AgentRuntime.configure() avant d'utiliser @raiton/agents.",
      })
    }
    return this._instance
  }

  static reset(): void {
    this._instance = null
  }
}
