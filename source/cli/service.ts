import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {
  CONTRACT_VERSION,
  PRESETS,
  RAITON_SUPPORTED_RANGE,
  configPath,
  loadProjectConfig,
  presetConfig,
  resolveAgentsConfig,
  resolveCapabilities,
  writeProjectConfig,
  capabilitySummary,
} from "../config.ts"
import type {AgentDefinitionInput, AgentScenario, AgentsConfig, AgentsConfigInput, CapabilityId} from "../types.ts"
import {MemoryAgentsAdapter} from "../adapters/memory.ts"
import {AgentKernel, AgentRuntime, createAgentKernel} from "../kernel.ts"
import {AgentError, isAgentError, AGENT_ERRORS} from "../errors.ts"
import {FakeAgentModel} from "../models.ts"
import {buildPlan, applyPlan, type Dialect, type Orm, type PersistencePlan} from "../persistence/generator.ts"
import {
  ATTESTATION_KEY_ENV,
  signAttestation,
  type AttestationKind,
  type SignedAttestation,
} from "../attestation.ts"
import {
  DECISION_CATALOG,
  evaluateReadiness,
  type NfrReport,
  type ReadinessEvidence,
} from "../readiness.ts"

export interface CliResult {
  code: number
  data?: unknown
  message?: string
}

const EXIT = {success: 0, usage: 1, prerequisite: 2, conflict: 3, diagnostic: 4, refused: 5, internal: 10}

function result(code: number, data?: unknown, message?: string): CliResult {
  return {code, data, message}
}

function errorResult(error: unknown): CliResult {
  if (isAgentError(error)) {
    const code = error.status === 409 ? EXIT.conflict
      : error.status === 500 ? EXIT.prerequisite
        : error.status === 404 ? EXIT.usage
          : EXIT.refused
    return result(code, {error: true, ...error.toJSON()}, error.message)
  }
  const anyError = error as any
  return result(EXIT.internal, {error: true, code: "AGENT_INTERNAL_ERROR", message: anyError?.message ?? String(error)}, anyError?.message ?? String(error))
}

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).flatMap(item => item.split(",")).map(item => item.trim()).filter(Boolean)
  if (typeof value === "string") return value.split(",").map(item => item.trim()).filter(Boolean)
  return []
}

function boolean(value: unknown, fallback = false): boolean {
  if (value === undefined) return fallback
  if (typeof value === "boolean") return value
  return String(value) === "true" || String(value) === "1"
}

function write(workdir: string, relative: string, content: string, files: string[]): void {
  const target = path.join(workdir, relative)
  fs.mkdirSync(path.dirname(target), {recursive: true})
  fs.writeFileSync(target, content, "utf-8")
  files.push(relative)
}

function readJsonFile<T>(target: string, fallback: T): T {
  if (!fs.existsSync(target)) return fallback
  try {
    return JSON.parse(fs.readFileSync(target, "utf-8")) as T
  } catch {
    return fallback
  }
}

function writeJsonFile(target: string, value: unknown): void {
  fs.mkdirSync(path.dirname(target), {recursive: true})
  fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf-8")
}

function agentFileContent(name: string, options: Record<string, any>): string {
  const tools = list(options.tools)
  const className = `${name.split(/[-_]/).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join("")}Agent`
  return `import {Agent, Tool} from "@raiton/agents"

@Agent({
  name: ${JSON.stringify(name)},
  description: ${JSON.stringify(String(options.description ?? `Agent ${name}`))},
  instructions: ${JSON.stringify(String(options.instructions ?? "Tu réponds de façon concise et factuelle. Utilise les outils autorisés lorsque c'est nécessaire."))},
  tools: ${JSON.stringify(tools)},
  budget: {maxSteps: ${Number(options.steps ?? 6)}, maxToolCalls: ${Number(options.toolCalls ?? 8)}},
})
export class ${className} {
${tools.length === 0 ? "  // Ajoutez des méthodes décorées @Tool pour outiller cet agent.\n" : tools.map(tool => `  @Tool({
    description: ${JSON.stringify(`Outil ${tool}`)},
    inputSchema: {type: "object", properties: {query: {type: "string"}}, required: ["query"], additionalProperties: false},
  })
  async ${tool.replace(/[^a-zA-Z0-9_]/g, "_")}(input: {query: string}) {
    return {query: input.query, tool: ${JSON.stringify(tool)}}
  }
`).join("\n")}}
`
}

export class AgentsCliService {
  constructor(private readonly workdir: string) {}

  private async kernel(options: {config?: AgentsConfigInput} = {}): Promise<AgentKernel> {
    const fileConfig = await loadProjectConfig(this.workdir)
    const config = resolveAgentsConfig({...fileConfig, ...(options.config ?? {})})
    const kernel = createAgentKernel(config, {adapter: new MemoryAgentsAdapter()})
    AgentRuntime.use(kernel)
    await kernel.seed()
    return kernel
  }

  async init(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const preset = String(options.preset ?? "local")
      if (!PRESETS.includes(preset as any)) {
        return result(EXIT.usage, {error: true, code: AGENT_ERRORS.CONFIG_INVALID.code, available: PRESETS}, `Preset inconnu « ${preset} ».`)
      }
      const existing = configPath(this.workdir)
      if (existing && !boolean(options.force) && !boolean(options.yes)) {
        return result(EXIT.conflict, {
          error: true,
          code: "AGENT_GENERATION_CONFLICT",
          file: path.relative(this.workdir, existing),
        }, "Une configuration existe déjà. Relancez avec --yes ou --force pour la fusionner.")
      }
      const presetValues = presetConfig(preset as any)
      const capabilities = options.capabilities
        ? resolveCapabilities(list(options.capabilities))
        : resolveCapabilities(presetValues.capabilities as CapabilityId[] | undefined)
      const config: AgentsConfigInput = {
        ...presetValues,
        capabilities,
        persistence: {
          orm: options.orm ?? null,
          dialect: options.dialect ?? "postgres",
          directory: options.directory ?? "source/agents/persistence",
        },
      }
      const resolved = resolveAgentsConfig(config)
      const files: string[] = []
      if (!boolean(options.dryRun)) {
        writeProjectConfig(this.workdir, config)
        files.push("raiton-agents.config.json")
        if (!fs.existsSync(path.join(this.workdir, "main.console.ts"))) {
          write(this.workdir, "main.console.ts", [
            "import {defineCli} from \"raiton/core\"",
            "",
            "export default defineCli({",
            "  packages: [\"@raiton/agents\"],",
            "})",
            "",
          ].join("\n"), files)
        }
        if (!fs.existsSync(path.join(this.workdir, "raiton.config.ts")) && !fs.existsSync(path.join(this.workdir, "raiton.config.json"))) {
          write(this.workdir, "raiton.config.ts", [
            "/** Configuration Raiton générée par `raiton agent init`. */",
            "export default {",
            "  agents: {",
            "    enabled: true,",
            "    module: {",
            `      mode: ${JSON.stringify(resolved.mode)},`,
            `      capabilities: ${JSON.stringify(resolved.capabilities)},`,
            `      defaultModel: ${JSON.stringify(resolved.defaultModel)},`,
            "    },",
            "  },",
            "}",
            "",
          ].join("\n"), files)
        }
        if (!fs.existsSync(path.join(this.workdir, "source", "agents", "plugin.ts"))) {
          write(this.workdir, "source/agents/plugin.ts", [
            "import {AgentsPlugin} from \"@raiton/agents\"",
            "",
            "export {AgentsPlugin}",
            "",
          ].join("\n"), files)
        }
        if (!fs.existsSync(path.join(this.workdir, "agents", "assistant.agent.ts"))) {
          write(this.workdir, "agents/assistant.agent.ts", agentFileContent("assistant", {
            description: "Agent de démonstration",
            tools: "lookup",
            steps: 4,
          }), files)
        }
        if (!fs.existsSync(path.join(this.workdir, "agents", "evals", "demo.json"))) {
          write(this.workdir, "agents/evals/demo.json", `${JSON.stringify({
            scenarios: [
              {name: "salutation", goal: "Dis bonjour", expected: "bonjour"},
            ],
          }, null, 2)}\n`, files)
        }
        if (resolved.persistence.orm) {
          const plan = buildPlan({
            orm: resolved.persistence.orm as Orm,
            dialect: resolved.persistence.dialect as Dialect,
            directory: resolved.persistence.directory,
          })
          files.push(...applyPlan(plan, this.workdir))
        }
      }
      return result(EXIT.success, {
        preset,
        mode: resolved.mode,
        capabilities: resolved.capabilities,
        contractVersion: CONTRACT_VERSION,
        raiton: RAITON_SUPPORTED_RANGE,
        files,
        dryRun: boolean(options.dryRun),
        goldenPath: [
          "raiton agent doctor",
          "raiton agent run assistant \"Dis bonjour\"",
          "raiton agent eval assistant --dataset ./agents/evals/demo.json",
        ],
      }, `Initialisation terminée avec le preset « ${preset} ».`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async doctor(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const report = await kernel.health()
      return result(report.status === "unhealthy" ? EXIT.diagnostic : EXIT.success, report, report.status === "healthy" ? "Diagnostic sain." : `Diagnostic ${report.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async capabilities(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = resolveAgentsConfig(await loadProjectConfig(this.workdir))
      const capabilities = capabilitySummary(config)
      return result(EXIT.success, {
        capabilities,
        active: capabilities.filter(item => item.enabled).map(item => item.id),
        implemented: capabilities.filter(item => item.implemented).map(item => item.id),
      }, `${config.capabilities.length} capacité(s) active(s).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async list(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const agents = await kernel.listAgents({
        status: options.status as any,
        ...(options.tenant !== undefined ? {tenantId: options.tenant} : {}),
      })
      return result(EXIT.success, agents, `${agents.length} agent(s).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async new(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const name = String(options.name ?? "").trim()
      if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) {
        return result(EXIT.usage, {error: true, code: AGENT_ERRORS.AGENT_INVALID.code, field: "name"}, "Nom invalide : utilisez des minuscules, des chiffres et des tirets.")
      }
      const relative = path.join("agents", `${name}.agent.ts`)
      if (fs.existsSync(path.join(this.workdir, relative)) && !boolean(options.force)) {
        return result(EXIT.conflict, {error: true, code: "AGENT_GENERATION_CONFLICT", file: relative}, "L'artifact existe déjà. Utilisez --force pour le remplacer.")
      }
      if (boolean(options.dryRun)) return result(EXIT.success, {file: relative, dryRun: true}, `Artifact simulé : ${relative}`)
      const files: string[] = []
      write(this.workdir, relative, agentFileContent(name, options), files)
      return result(EXIT.success, {files, name}, `Artifact créé : ${relative}`)
    } catch (error) {
      return errorResult(error)
    }
  }

  private async resolveAgentFile(name: string, explicit?: string): Promise<string> {
    if (explicit) {
      const target = path.resolve(this.workdir, explicit)
      if (!fs.existsSync(target)) throw new AgentError(AGENT_ERRORS.ARTIFACT_INVALID, {file: explicit})
      return target
    }
    const candidates = [
      path.join(this.workdir, "agents", `${name}.agent.ts`),
      path.join(this.workdir, "source", "agents", `${name}.agent.ts`),
      path.join(this.workdir, "agents", `${name}.ts`),
    ]
    const found = candidates.find(candidate => fs.existsSync(candidate))
    if (!found) throw new AgentError(AGENT_ERRORS.ARTIFACT_INVALID, {agent: name, candidates: candidates.map(item => path.relative(this.workdir, item))})
    return found
  }

  private async loadAgent(kernel: AgentKernel, name: string, file?: string): Promise<string> {
    const target = await this.resolveAgentFile(name, file)
    const module = await import(`${pathToFileURL(target).href}?t=${Date.now()}`)
    const {agents} = await kernel.defineArtifact(module, path.relative(this.workdir, target))
    if (agents.length === 0) throw new AgentError(AGENT_ERRORS.ARTIFACT_INVALID, {file: path.relative(this.workdir, target)})
    return agents.some(agent => agent.name === name) ? name : agents[0].name
  }

  async run(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const name = String(options.agent ?? options.name ?? "assistant")
      const goal = String(options.goal ?? "Dis bonjour")
      const kernel = await this.kernel()
      const resolved = await this.loadAgent(kernel, name, options.file)
      const input = options.input ? JSON.parse(String(options.input)) : undefined
      const outcome = await kernel.run(resolved, {
        goal,
        input,
        principalId: options.principal ?? null,
        tenantId: options.tenant ?? null,
        actorId: options.actor ?? null,
        scopes: list(options.scopes),
        delegationToken: options.delegationToken ?? null,
        traceparent: options.traceparent ?? null,
        model: new FakeAgentModel(),
      })
      return result(outcome.run.status === "completed" ? EXIT.success : EXIT.refused, {
        runId: outcome.run.id,
        status: outcome.run.status,
        result: outcome.result,
        approvalId: outcome.approval?.id,
        tokens: outcome.run.tokens,
        cost: outcome.run.cost,
        steps: outcome.steps.map(step => ({index: step.index, type: step.type, content: step.content})),
      }, outcome.result ?? outcome.run.error ?? `Exécution ${outcome.run.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async inspect(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const runId = String(options.runId ?? options.id ?? "")
      if (!runId) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.RUN_NOT_FOUND.code}, "Identifiant de run requis.")
      const kernel = await this.kernel()
      const inspection = await kernel.inspect(runId, {
        ...(options.tenant !== undefined ? {tenantId: options.tenant} : {}),
      })
      return result(EXIT.success, inspection, `Run ${inspection.run.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async eval(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const name = String(options.agent ?? "assistant")
      const dataset = options.dataset ? path.resolve(this.workdir, String(options.dataset)) : null
      if (!dataset || !fs.existsSync(dataset)) {
        return result(EXIT.usage, {error: true, code: AGENT_ERRORS.EVAL_DATASET_INVALID.code}, "Dataset JSON requis via --dataset.")
      }
      const scenarios = JSON.parse(fs.readFileSync(dataset, "utf-8")) as AgentScenario[] | {scenarios: AgentScenario[]}
      const kernel = await this.kernel()
      const resolved = await this.loadAgent(kernel, name, options.file)
      const report = await kernel.evaluate(resolved, scenarios, {
        gate: boolean(options.gate, false),
        baselineId: options.baseline,
        publishBaseline: boolean(options.publishBaseline, false),
        publishedBy: options.actor ?? null,
      })
      return result(report.status === "passed" ? EXIT.success : EXIT.refused, report, `Évaluation ${report.status} (score ${report.score.toFixed(2)}).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async replay(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const runId = String(options.runId ?? options.id ?? "")
      if (!runId) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.RUN_NOT_FOUND.code}, "Identifiant de run requis.")
      const kernel = await this.kernel()
      const mode = String(options.mode ?? "strict") === "live" ? "live" : "strict"
      const replay = await kernel.replay(runId, {
        mode,
        ...(options.tenant !== undefined ? {context: {tenantId: options.tenant}} : {}),
      })
      return result(replay.differences.length === 0 ? EXIT.success : EXIT.conflict, replay, replay.differences.length === 0
        ? `Replay ${mode} identique.`
        : `Replay ${mode} divergent (${replay.differences.length} différence(s)).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async handoff(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const parentRunId = String(options.parentRunId ?? options.runId ?? "")
      const target = String(options.target ?? "")
      if (!parentRunId || !target) {
        return result(EXIT.usage, {error: true, code: AGENT_ERRORS.HANDOFF_INVALID.code}, "parentRunId et target sont requis.")
      }
      const kernel = await this.kernel()
      const outcome = await kernel.handoff(parentRunId, {
        target,
        goal: options.goal,
        input: options.input ? JSON.parse(String(options.input)) : undefined,
        budgetMode: options.budgetMode,
        failureOwner: options.failureOwner,
      })
      return result(outcome.child.run.status === "completed" ? EXIT.success : EXIT.refused, outcome, `Handoff ${outcome.handoff.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async delegate(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const subjectId = String(options.subject ?? options.subjectId ?? "")
      if (!subjectId) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.IDENTITY_REQUIRED.code}, "Sujet requis via --subject.")
      const kernel = await this.kernel()
      const issued = await kernel.delegate({
        subjectId,
        actorId: options.actor ?? null,
        agentId: options.agent ?? null,
        audience: options.audience,
        scopes: list(options.scopes),
        ttlSeconds: options.ttl ? Number(options.ttl) : undefined,
        tenantId: options.tenant ?? null,
      })
      return result(EXIT.success, {token: issued.token, jti: issued.claims.jti, expiresAt: issued.record.expiresAt}, "Jeton de délégation émis.")
    } catch (error) {
      return errorResult(error)
    }
  }

  async revokeDelegation(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const jti = String(options.jti ?? "")
      if (!jti) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.DELEGATION_TOKEN_INVALID.code}, "jti requis.")
      const kernel = await this.kernel()
      return result(EXIT.success, await kernel.revokeDelegation(jti), "Jeton révoqué.")
    } catch (error) {
      return errorResult(error)
    }
  }

  async mcpTrust(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const name = String(options.name ?? "")
      const transport = String(options.transport ?? "memory")
      const allowedTools = list(options.tools)
      const kernel = await this.kernel()
      const server = await kernel.trustMcpServer({
        name,
        transport: transport as any,
        allowedTools,
        sensitiveTools: list(options.sensitiveTools),
        scopes: list(options.scopes),
        quotaPerMinute: options.quota ? Number(options.quota) : undefined,
        schemaPolicy: options.schemaPolicy,
        tenantId: options.tenant ?? null,
      })
      return result(EXIT.success, server, `Serveur MCP ${server.name} approuvé.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async mcpDiscover(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (boolean(options.register, true)) {
        const tools = await kernel.registerMcpTools(String(options.name), {tenantId: options.tenant ?? null})
        return result(EXIT.success, {server: options.name, tools}, `${tools} outil(s) MCP enregistré(s).`)
      }
      const tools = await kernel.discoverMcpServer(String(options.name), {tenantId: options.tenant ?? null})
      return result(EXIT.success, tools, `${tools.length} outil(s) MCP découvert(s).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async mcpCall(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const args = options.args ? JSON.parse(String(options.args)) : {}
      const output = await kernel.mcpCall(String(options.name), args, {
        tenantId: options.tenant ?? null,
        scopes: list(options.scopes),
      })
      return result(EXIT.success, output)
    } catch (error) {
      return errorResult(error)
    }
  }

  async mcpList(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const servers = await kernel.mcpClient.listServers(options.tenant ?? null)
      return result(EXIT.success, servers, `${servers.length} serveur(s) MCP.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async decide(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const id = String(options.id ?? options.decisionId ?? "").toUpperCase()
      const decision = DECISION_CATALOG.find(item => item.id === id)
      if (!decision) {
        return result(EXIT.usage, {error: true, code: "AGENT_DECISION_UNKNOWN", available: DECISION_CATALOG.map(item => item.id)}, `Décision inconnue « ${id} ».`)
      }
      const keyEnv = String(options.keyEnv ?? ATTESTATION_KEY_ENV)
      const key = process.env[keyEnv]
      if (!key) {
        return result(EXIT.usage, {error: true, code: "AGENT_ATTESTATION_KEY_MISSING", keyEnv}, `Définir la clé ${keyEnv}.`)
      }
      const status = String(options.decision ?? options.status ?? "accepted")
      if (!["accepted", "rejected", "deferred"].includes(status)) {
        return result(EXIT.usage, {error: true, code: "AGENT_DECISION_STATUS_INVALID", status}, "Statut : accepted, rejected ou deferred.")
      }
      const record = signAttestation({
        kind: "decision",
        id,
        owner: String(options.owner ?? "product-owner"),
        role: String(options.role ?? "product-owner"),
        subject: status,
        evidence: list(options.evidence ?? options.evidenceFiles),
        note: options.note ? String(options.note) : null,
      }, key)
      const target = path.join(this.workdir, "release", "decisions.json")
      const decisions = readJsonFile<Record<string, SignedAttestation>>(target, {})
      decisions[id] = record
      writeJsonFile(target, decisions)
      return result(EXIT.success, record, `Décision ${id} ${status} signée.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async attest(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kind = String(options.kind ?? "") as AttestationKind
      if (!["threat-model", "retention-policy", "dsr-owner", "quorum", "nfr", "decision"].includes(kind)) {
        return result(EXIT.usage, {error: true, code: "AGENT_ATTESTATION_KIND_INVALID", kind}, "Type d'attestation invalide.")
      }
      const keyEnv = String(options.keyEnv ?? ATTESTATION_KEY_ENV)
      const key = process.env[keyEnv]
      if (!key) {
        return result(EXIT.usage, {error: true, code: "AGENT_ATTESTATION_KEY_MISSING", keyEnv}, `Définir la clé ${keyEnv}.`)
      }
      const record = signAttestation({
        kind,
        id: String(options.id ?? kind),
        owner: String(options.owner ?? "unknown-owner"),
        role: String(options.role ?? kind),
        subject: options.subject ? String(options.subject) : null,
        independent: boolean(options.independent, false),
        evidence: list(options.evidence ?? options.evidenceFiles),
        note: options.note ? String(options.note) : null,
      }, key)
      const target = path.join(this.workdir, "release", "attestations.json")
      const records = readJsonFile<SignedAttestation[]>(target, [])
      const next = records.filter(item => !(item.kind === record.kind && item.id === record.id))
      next.push(record)
      writeJsonFile(target, next)
      return result(EXIT.success, record, `Attestation ${kind}/${record.id} signée.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async readiness(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const keyEnv = String(options.keyEnv ?? ATTESTATION_KEY_ENV)
      const key = process.env[keyEnv] ?? null
      const release = path.join(this.workdir, "release")
      const decisions = readJsonFile<Record<string, SignedAttestation>>(path.join(release, "decisions.json"), {})
      const attestations = readJsonFile<SignedAttestation[]>(path.join(release, "attestations.json"), [])
      const nfr = readJsonFile<NfrReport | null>(
        path.join(release, "nfr.json"),
        options.nfr ? readJsonFile<NfrReport | null>(String(options.nfr), null) : null,
      )
      const kernel = await this.kernel()
      const evidence: ReadinessEvidence = {decisions, attestations, nfr}
      const report = evaluateReadiness(evidence, kernel.config, {
        key,
        allowLocalEnvironment: boolean(options.allowLocal, false),
      })
      return result(report.status === "ready" ? EXIT.success : EXIT.diagnostic, report, report.status === "ready"
        ? "Readiness release : prêt."
        : `Readiness release : bloqué (${report.summary.failed} échec(s), ${report.summary.pending} en attente).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async diagnostics(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const report = await kernel.health()
      return result(report.status === "unhealthy" ? EXIT.diagnostic : EXIT.success, report, `Diagnostic ${report.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async kill(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const target = String(options.target ?? "")
      const reason = String(options.reason ?? "Arrêt d'urgence demandé")
      if (!target) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.SANDBOX_LIMIT.code}, "Cible requise.")
      if (!boolean(options.yes) && !boolean(options.ci)) {
        return result(EXIT.conflict, {error: true, code: "AGENT_CONFIRMATION_REQUIRED", target}, "Confirmer avec --yes.")
      }
      const kernel = await this.kernel()
      const record = kernel.sandbox.kill(target, reason, {
        tenantId: options.tenant ?? null,
        activatedBy: options.actor ?? options.principal ?? null,
      })
      return result(EXIT.success, record, `Kill switch activé pour ${target}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async revive(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const target = String(options.target ?? "")
      if (!target) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.SANDBOX_LIMIT.code}, "Cible requise.")
      const kernel = await this.kernel()
      const revived = kernel.sandbox.revive(target, {actorId: options.actor ?? options.principal ?? null})
      return result(EXIT.success, {target, revived}, revived ? `Kill switch levé pour ${target}.` : `Aucun kill switch actif pour ${target}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async audit(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (boolean(options.export)) {
        const payload = await kernel.audit.export()
        return result(EXIT.success, payload, `${payload.count} preuve(s) exportée(s).`)
      }
      const verification = await kernel.audit.verify()
      return result(verification.valid ? EXIT.success : EXIT.diagnostic, verification, verification.valid
        ? `Chaîne d'audit valide (${verification.records} preuve(s)).`
        : `Chaîne d'audit rompue à ${verification.brokenAt}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async retention(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (boolean(options.purge)) {
        if (!boolean(options.yes) && !boolean(options.ci)) {
          return result(EXIT.conflict, {error: true, code: "AGENT_CONFIRMATION_REQUIRED"}, "Confirmer avec --yes.")
        }
        const outcome = await kernel.governance.purge()
        return result(EXIT.success, outcome, `${outcome.removed} enregistrement(s) purgé(s).`)
      }
      if (boolean(options.holds)) return result(EXIT.success, await kernel.governance.listHolds(options.tenant))
      return result(EXIT.success, kernel.governance.retentionMatrix(), "Matrice de rétention.")
    } catch (error) {
      return errorResult(error)
    }
  }

  async dsr(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const principalId = String(options.principal ?? options.subject ?? "")
      if (!principalId) return result(EXIT.usage, {error: true, code: AGENT_ERRORS.IDENTITY_REQUIRED.code}, "Principal requis.")
      const kernel = await this.kernel()
      const kind = String(options.kind ?? "export")
      const outcome = kind === "delete"
        ? await kernel.governance.deleteSubject({principalId, tenantId: options.tenant ?? null, requestedBy: options.actor ?? null})
        : kind === "anonymize"
          ? await kernel.governance.anonymizeSubject({principalId, tenantId: options.tenant ?? null, requestedBy: options.actor ?? null})
          : await kernel.governance.exportSubject({principalId, tenantId: options.tenant ?? null, requestedBy: options.actor ?? null})
      return result(outcome.request.status === "completed" ? EXIT.success : EXIT.refused, outcome, `DSR ${kind} ${outcome.request.status}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async studio(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const resources = kernel.studio()
      return result(EXIT.success, resources, `${resources.length} ressource(s) Studio.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async outbox(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (boolean(options.retry)) {
        const retried = await kernel.outbox.retryFailed()
        return result(EXIT.success, {retried}, `${retried} message(s) remis en file.`)
      }
      if (options.replay) {
        const record = await kernel.outbox.replayDeadLetter(String(options.replay))
        return result(record ? EXIT.success : EXIT.usage, record, record ? "Message replacé en file." : "Message introuvable.")
      }
      if (boolean(options.dead)) return result(EXIT.success, await kernel.outbox.deadLetters())
      return result(EXIT.success, await kernel.outbox.stats(), "État de l'outbox.")
    } catch (error) {
      return errorResult(error)
    }
  }

  async generate(options: Record<string, any> = {}): Promise<CliResult> {    try {
      const plan: PersistencePlan = buildPlan({
        orm: (options.orm ?? "generic") as Orm,
        dialect: (options.dialect ?? "postgres") as Dialect,
        directory: options.out ?? "source/agents/persistence",
        tablePrefix: options.prefix ?? "",
      })
      const files = applyPlan(plan, this.workdir, boolean(options.dryRun))
      return result(EXIT.success, {
        orm: plan.orm,
        dialect: plan.dialect,
        directory: plan.directory,
        files,
        dryRun: boolean(options.dryRun),
      }, `Plan de persistance ${plan.orm}/${plan.dialect} généré.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async serve(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (!kernel.config.capabilities.includes("mcp-server")) {
        return result(EXIT.refused, {
          error: true,
          code: AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING.code,
          hint: "Activer la capacité mcp-server dans la configuration.",
        }, "La capacité mcp-server est désactivée.")
      }
      if (!kernel.config.mcp.server.enabled) {
        return result(EXIT.refused, {
          error: true,
          code: AGENT_ERRORS.CONFIG_INVALID.code,
          hint: "Activer mcp.server.enabled dans la configuration.",
        }, "Le serveur MCP est désactivé dans la configuration.")
      }
      const manifest = kernel.mcpServer.manifest()
      return result(EXIT.success, manifest, "Manifeste MCP agents généré.")
    } catch (error) {
      return errorResult(error)
    }
  }
}
