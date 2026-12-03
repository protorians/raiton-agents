import type {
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
  ApprovalDecision,
  HealthCheck,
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
import {EvalService} from "./evals.ts"
import {AgentRunner} from "./runner.ts"
import {AgentEventPublisher, AGENT_EVENTS, type AgentLifecycleEvent} from "./events.ts"
import type {HarvestedAgent} from "./decorators.ts"

export interface AgentKernelOptions {
  adapter?: AgentsAdapter
  model?: AgentModel
  now?: () => number
  onEvent?: (event: AgentLifecycleEvent) => void
  validateCapabilities?: boolean
}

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
  private readonly now: () => number

  constructor(config: AgentsConfig, adapter: AgentsAdapter, options: AgentKernelOptions = {}) {
    this.config = config
    this.adapter = adapter
    this.now = options.now ?? (() => Date.now())
    this.events = new AgentEventPublisher()
    if (options.onEvent) this.events.onEvent(options.onEvent)
    this.registry = new AgentRegistry(adapter, config)
    this.tools = new ToolRegistry(adapter, config)
    this.memory = new AgentMemory(adapter, config)
    this.approvals = new ApprovalService(adapter, config)
    this.identity = new IdentityService(adapter, config)
    this.sandbox = new SandboxService(config)
    this.traces = new TraceService(adapter, config)
    this.evals = new EvalService(adapter, config, {
      run: (agent, runOptions) => this.runner.run(agent, runOptions),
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
      model: options.model,
      now: this.now,
    })
  }

  validate(): this {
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
    validateCapabilityComposition(this.config)
    return this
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
    }
  }

  async doctor(): Promise<AgentsHealthReport> {
    return this.health()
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

  async approve(approvalId: string, decision: ApprovalDecision): Promise<AgentRunResult> {
    return this.runner.approve(approvalId, decision)
  }

  async cancel(runId: string, reason?: string): Promise<AgentRunResult> {
    return this.runner.cancel(runId, reason)
  }

  async inspect(runId: string) {
    return this.runner.inspect(runId)
  }

  async replay(runId: string): Promise<{original: any; replayed: AgentRunResult; differences: string[]; replay: AgentReplay}> {
    return this.runner.replay(runId)
  }

  async evaluate(agentOrName: AgentDefinition | string, scenarios: AgentScenario[] | unknown, options: {tenantId?: string | null; gate?: boolean} = {}): Promise<AgentEvalRun> {
    const agent = typeof agentOrName === "string" ? await this.registry.get(agentOrName) : agentOrName
    const parsed = Array.isArray(scenarios) ? scenarios : this.evals.parseScenarios(scenarios)
    const result = await this.evals.run(agent, parsed, {tenantId: options.tenantId})
    if (options.gate ?? this.config.evals.gate) this.evals.assertGate(result)
    return result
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
    Boolean(value && value.planning && value.sandbox && value.traces && value.evals)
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
