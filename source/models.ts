import type {
  AgentModel,
  AgentModelRequest,
  AgentModelResponse,
  AgentModelScriptEntry,
} from "./types.ts"

/** Deterministic, offline model for tests, demos and evaluations. */
export class FakeAgentModel implements AgentModel {
  readonly name = "fake-agent-model"
  private readonly script: AgentModelScriptEntry[]
  private index = 0

  constructor(script: AgentModelScriptEntry[] = []) {
    this.script = [...script]
  }

  async complete(request: AgentModelRequest): Promise<AgentModelResponse> {
    const entry = this.script[this.index]
    if (entry) {
      this.index += 1
      return structuredClone(entry)
    }
    this.index += 1
    const answer = `Réponse déterministe de ${request.agent.name} : ${request.goal}`
    return {final: answer, tokens: 12, cost: 0}
  }
}

export class ScriptedAgentModel extends FakeAgentModel {}

export interface AiChatResultLike {
  content?: string
  toolCalls?: Array<{name?: string; tool?: string; arguments?: Record<string, unknown> | string}>
  usage?: {inputTokens?: number; outputTokens?: number}
  cost?: {amount?: number}
}

export interface AiGatewayLike {
  chat(input: Record<string, unknown>, context?: Record<string, unknown>): Promise<AiChatResultLike>
}

export interface AiAgentModelOptions {
  model?: string
  system?: string
}

/**
 * Adapt a @raiton/ai gateway to the agent runtime without importing it.
 * This keeps @raiton/agents independent from provider SDKs and AI versions.
 */
export function createAiAgentModel(ai: {gateway: AiGatewayLike}, options: AiAgentModelOptions = {}): AgentModel {
  return {
    name: "raiton-ai",
    async complete(request) {
      const result = await ai.gateway.chat({
        model: options.model ?? request.agent.model,
        messages: request.messages.map(message => ({
          role: message.role,
          content: message.content,
          ...(message.toolName ? {name: message.toolName} : {}),
        })),
        tools: request.tools.map(tool => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      })
      const tokens = (result.usage?.inputTokens ?? 0) + (result.usage?.outputTokens ?? 0)
      const cost = result.cost?.amount ?? 0
      const call = result.toolCalls?.[0]
      if (call) {
        let args = call.arguments ?? {}
        if (typeof args === "string") {
          try {
            args = JSON.parse(args)
          } catch {
            args = {}
          }
        }
        return {
          thought: result.content ?? undefined,
          toolCall: {name: String(call.name ?? call.tool ?? ""), arguments: args as Record<string, any>},
          tokens,
          cost,
        }
      }
      return {final: result.content ?? "", tokens, cost}
    },
  }
}
