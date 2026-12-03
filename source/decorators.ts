import "reflect-metadata"
import type {
  AgentDefinitionInput,
  JsonObject,
  MemoryScope,
  ToolRegistration,
  ToolSource,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export const AGENT_METADATA = "raiton:agents:definition"
export const AGENT_TOOL_METADATA = "raiton:agents:tool"
export const AGENT_MEMORY_METADATA = "raiton:agents:memory"

export interface AgentDecoratorOptions extends Omit<AgentDefinitionInput, "name"> {
  name?: string
}

export interface ToolDecoratorOptions {
  name?: string
  description?: string
  inputSchema?: JsonObject
  outputSchema?: JsonObject
  scopes?: string[]
  sensitive?: boolean
  source?: ToolSource
  timeoutMs?: number
}

export interface MemoryDecoratorOptions {
  scope?: MemoryScope
  key?: string
  ttlDays?: number
}

/** Declare a class as a versioned agent artifact. */
export function Agent(options: AgentDecoratorOptions = {}): ClassDecorator {
  return (target) => {
    Reflect.defineMetadata(AGENT_METADATA, {...options}, target)
  }
}

/** Declare a class method as an executable, schema-validated tool. */
export function Tool(options: ToolDecoratorOptions = {}): MethodDecorator {
  return (target, propertyKey) => {
    Reflect.defineMetadata(AGENT_TOOL_METADATA, {...options}, target, propertyKey)
  }
}

/** Attach conversation/long-term memory defaults to an agent class. */
export function Memory(options: MemoryDecoratorOptions = {}): ClassDecorator {
  return (target) => {
    Reflect.defineMetadata(AGENT_MEMORY_METADATA, {...options}, target)
  }
}

export function agentMetadata(target: any): AgentDecoratorOptions | undefined {
  return Reflect.getMetadata(AGENT_METADATA, target)
}

export function toolMetadata(target: any, propertyKey: string | symbol): ToolDecoratorOptions | undefined {
  return Reflect.getMetadata(AGENT_TOOL_METADATA, target, propertyKey)
}

export function memoryMetadata(target: any): MemoryDecoratorOptions | undefined {
  return Reflect.getMetadata(AGENT_MEMORY_METADATA, target)
}

export interface HarvestedAgent {
  definition: AgentDefinitionInput
  tools: ToolRegistration[]
  instance: any
}

function className(target: any): string {
  return String(target?.name ?? "Agent")
    .replace(/Agent$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase() || "agent"
}

/**
 * Turn decorated classes exported by an `*.agent.ts` artifact into runtime
 * definitions and tool registrations. One class yields exactly one agent;
 * one decorated method yields exactly one tool.
 */
export function harvestAgentModule(module: Record<string, any>, source?: string): HarvestedAgent[] {
  const harvested: HarvestedAgent[] = []
  for (const [exportName, value] of Object.entries(module)) {
    if (typeof value !== "function") continue
    const metadata = agentMetadata(value)
    if (!metadata) continue
    let instance: any
    try {
      instance = new value()
    } catch (error: any) {
      throw new AgentError(AGENT_ERRORS.ARTIFACT_INVALID, {
        artifact: source ?? exportName,
        message: error?.message ?? String(error),
      })
    }
    const memory = memoryMetadata(value) ?? {}
    const tools: ToolRegistration[] = []
    const prototype = value.prototype ?? {}
    for (const propertyKey of Object.getOwnPropertyNames(prototype)) {
      if (propertyKey === "constructor") continue
      const tool = toolMetadata(prototype, propertyKey)
      if (!tool) continue
      const handler = instance?.[propertyKey]
      if (typeof handler !== "function") {
        throw new AgentError(AGENT_ERRORS.ARTIFACT_INVALID, {
          artifact: source ?? exportName,
          tool: tool.name ?? propertyKey,
          message: "La méthode décorée @Tool n'est pas une fonction.",
        })
      }
      tools.push({
        name: tool.name ?? propertyKey,
        description: tool.description ?? tool.name ?? propertyKey,
        inputSchema: tool.inputSchema ?? {type: "object", properties: {}},
        outputSchema: tool.outputSchema,
        scopes: tool.scopes ?? [],
        sensitive: tool.sensitive ?? false,
        source: tool.source ?? "decorator",
        timeoutMs: tool.timeoutMs,
        handler: handler.bind(instance),
      })
    }
    harvested.push({
      definition: {
        ...metadata,
        name: metadata.name ?? className(value),
        description: metadata.description ?? `Agent ${exportName}`,
        source: source ?? exportName,
        memory: {
          conversation: metadata.memory?.conversation ?? true,
          longTerm: metadata.memory?.longTerm ?? Boolean(memory.scope === "long-term"),
        },
        metadata: {
          ...(metadata.metadata ?? {}),
          ...(memory.key ? {memoryKey: memory.key} : {}),
          ...(memory.ttlDays !== undefined ? {memoryTtlDays: memory.ttlDays} : {}),
        },
      },
      tools,
      instance,
    })
  }
  return harvested
}
