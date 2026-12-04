import "reflect-metadata"
import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {Plugin} from "raiton/framework"
import {Application, RaitonConfig} from "raiton/core"
import type {PluginScope} from "raiton/core"
import type {AgentsAdapter, AgentsConfigInput, AgentsHealthReport} from "./types.ts"
import {MemoryAgentsAdapter} from "./adapters/memory.ts"
import {AgentKernel, AgentRuntime} from "./kernel.ts"
import {CONTRACT_VERSION, loadProjectConfig, resolveAgentsConfig, validateCapabilityComposition} from "./config.ts"
import {AGENT_EVENTS} from "./events.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {assertSinglePackage, getMount, mountOnce} from "./instance.ts"
import {hashValue} from "./utils/redact.ts"

let providedAdapter: AgentsAdapter | (() => AgentsAdapter) | null = null
let lastKernel: AgentKernel | null = null

export function setAgentsAdapter(adapter: AgentsAdapter | (() => AgentsAdapter) | null): void {
  providedAdapter = adapter
}

export function getAgentsAdapter(): AgentsAdapter {
  if (!providedAdapter) return new MemoryAgentsAdapter()
  return typeof providedAdapter === "function" ? providedAdapter() : providedAdapter
}

export function getAgentsKernel(): AgentKernel | null {
  return lastKernel
}

async function moduleConfig(project: Record<string, any>): Promise<AgentsConfigInput> {
  const agents = project.agents ?? project.agent ?? {}
  const nested = agents.module ?? project.agentsModule ?? {}
  const adapter = agents.adapter
  if (adapter && typeof adapter === "object" && typeof adapter.transaction === "function") {
    providedAdapter = adapter as AgentsAdapter
  }
  const fileConfig = await loadProjectConfig(process.cwd())
  return {...fileConfig, ...nested} as AgentsConfigInput
}

async function generatedAdapter(config: ReturnType<typeof resolveAgentsConfig>, project: Record<string, any>): Promise<AgentsAdapter | undefined> {
  if (providedAdapter) return undefined
  const orm = config.persistence.orm
  if (!orm) return undefined
  const candidates = [
    path.join("source", "agents", "persistence", String(orm), "adapter.ts"),
    path.join(config.persistence.directory, "agents", "persistence", String(orm), "adapter.ts"),
    path.join("source", "agents", "persistence", "adapter.ts"),
  ]
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      const module = await import(pathToFileURL(path.resolve(candidate)).href)
      const factoryName = Object.keys(module).find(key => /^create.*AgentsAdapter$/.test(key))
      const token = (typeof project.orm === "string" ? project.orm : project.orm?.token) ?? orm
      const provider = Application.container.get(token) as any
      const db = provider?.db ?? provider?.client ?? provider?.connection ?? provider
      if (module.default && typeof module.default.transaction === "function") return module.default as AgentsAdapter
      if (factoryName && typeof module[factoryName] === "function") {
        if (!db) throw new Error(`Le provider ORM "${token}" est introuvable dans le conteneur.`)
        const adapter = module[factoryName](db)
        if (adapter && typeof adapter.transaction === "function") return adapter as AgentsAdapter
      }
      throw new Error(`Le fichier ${candidate} n'expose pas de fabrique d'adaptateur.`)
    } catch (error: any) {
      throw new AgentError(AGENT_ERRORS.ADAPTER_INCOMPLETE, {
        file: candidate,
        message: error?.message ?? String(error),
        hint: "Générez le kit ORM Raiton et vérifiez le token du provider.",
      })
    }
  }
  return undefined
}

/** Idempotent module plugin: configures the kernel and publishes lifecycle events. */
@Plugin({name: "raiton-agents"})
export class AgentsPlugin {
  async setup(scope: PluginScope): Promise<void> {
    assertSinglePackage()
    const project = RaitonConfig.toObject() as Record<string, any>
    const input = await moduleConfig(project)
    const config = resolveAgentsConfig(input)
    validateCapabilityComposition(config)

    const configuredAdapter = await generatedAdapter(config, project)
    const adapter = configuredAdapter ?? getAgentsAdapter()
    const configKey = hashValue({config, adapter: adapter.name}).slice(0, 16)
    const mountedKernel = getMount<AgentKernel>(`raiton-agents:kernel:${configKey}`)
    if (mountedKernel && mountedKernel.adapter === adapter) {
      lastKernel = mountedKernel
      AgentRuntime.use(mountedKernel)
      return
    }
    const mounted = mountOnce(`raiton-agents:kernel:${configKey}`, () => new AgentKernel(config, adapter).validate())
    const kernel = mounted.value
    lastKernel = kernel
    AgentRuntime.use(kernel)
    await kernel.seed()
    if (!mounted.created) return

    const hooks = mountOnce(`raiton-agents:hooks:${configKey}`, () => {
      scope.addHook("onStart", async () => {
        await kernel.logEvent("AgentStarted", {
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          contractVersion: CONTRACT_VERSION,
        }, {})
      })

      if (typeof (scope as any).use === "function") {
        ;(scope as any).use(async ({context, next}: any) => {
          context.state.agentsModule = {
            name: "@raiton/agents",
            capabilities: config.capabilities,
            adapter: kernel.adapter.name,
          }
          return next()
        })
      }
      return true
    })
    if (!hooks.created) return
  }
}

export async function agentsHealth(kernel: AgentKernel | null = AgentRuntime.current): Promise<AgentsHealthReport> {
  if (!kernel) {
    return {
      status: "unhealthy",
      mode: "single",
      adapter: "none",
      capabilities: [],
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending: ["kernel"]},
      agents: {total: 0, active: 0},
      checks: [{
        name: "kernel",
        status: "fail",
        message: "Kernel non configuré",
        remediation: "Montez AgentsPlugin ou appelez AgentRuntime.configure().",
      }],
    }
  }
  return kernel.health()
}

export {AGENT_EVENTS}
