import type {
  AgentModel,
  AgentModelRequest,
  AgentModelResponse,
  AgentModelScriptEntry,
  AgentStep,
  AgentTrace,
  JsonValue,
  ReplayPin,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export interface ReplayPlan {
  script: AgentModelScriptEntry[]
  toolResults: Record<string, JsonValue[]>
  pinned: ReplayPin
  manifest: string[]
}

/**
 * Rebuild a deterministic model script and tool-result ledger from a recorded
 * trace. Strict replay never calls a provider or a tool; it restores recorded
 * responses and verifies pinned versions.
 */
export function buildReplayPlan(trace: AgentTrace): ReplayPlan {
  const script: AgentModelScriptEntry[] = []
  const toolResults: Record<string, JsonValue[]> = {}
  let last: AgentModelScriptEntry | null = null

  for (const step of trace.steps) {
    if (step.type === "thought") {
      const entry: AgentModelScriptEntry = {thought: step.content, tokens: step.tokens, cost: step.cost}
      script.push(entry)
      last = entry
      continue
    }
    if (step.type === "tool") {
      const call = {
        name: step.toolName ?? "unknown",
        arguments: (step.toolArgs ?? {}) as Record<string, JsonValue>,
      }
      if (last && !last.toolCall && last.final === undefined) {
        last.toolCall = call
        last.tokens = (last.tokens ?? 0) + step.tokens
        last.cost = (last.cost ?? 0) + step.cost
      } else {
        const entry: AgentModelScriptEntry = {toolCall: call, tokens: step.tokens, cost: step.cost}
        script.push(entry)
        last = entry
      }
      continue
    }
    if (step.type === "observation") {
      const name = step.toolName ?? "unknown"
      toolResults[name] = [...(toolResults[name] ?? []), step.toolResult ?? null]
      continue
    }
    if (step.type === "final") {
      const entry: AgentModelScriptEntry = {final: step.content, tokens: step.tokens, cost: step.cost}
      script.push(entry)
      last = entry
    }
  }

  if (script.length === 0 || !script.some(entry => entry.final !== undefined)) {
    throw new AgentError(AGENT_ERRORS.RUN_NOT_RESUMABLE, {
      reason: "La trace ne contient pas de réponse finale rejouable.",
    })
  }

  return {
    script,
    toolResults,
    pinned: {
      agentVersion: trace.agentVersion,
      model: trace.model ?? null,
      tools: trace.toolHashes ?? {},
    },
    manifest: ["clock", "network", "model", "tool", "random"],
  }
}

export class StrictReplayModel implements AgentModel {
  readonly name = "strict-replay"
  private index = 0

  constructor(private readonly script: AgentModelScriptEntry[]) {}

  async complete(_request: AgentModelRequest): Promise<AgentModelResponse> {
    const entry = this.script[this.index]
    if (!entry) {
      throw new AgentError(AGENT_ERRORS.REPLAY_MISMATCH, {
        reason: "script_exhausted",
        step: this.index,
        recorded: this.script.length,
      })
    }
    this.index += 1
    return structuredClone(entry)
  }
}

export function toolResultFor(plan: ReplayPlan, toolName: string): JsonValue {
  const queue = plan.toolResults[toolName]
  if (!queue || queue.length === 0) {
    throw new AgentError(AGENT_ERRORS.REPLAY_MISMATCH, {reason: "missing_tool_result", tool: toolName})
  }
  return structuredClone(queue.shift() as JsonValue)
}

/**
 * Collect the approval/decision steps that immediately precede each tool call
 * so a strict replay restores the recorded decision path as well as the result.
 */
export function replayPrefixSteps(trace: AgentTrace): Record<string, AgentStep[][]> {
  const output: Record<string, AgentStep[][]> = {}
  let pending: AgentStep[] = []
  for (const step of trace.steps) {
    if (step.type === "approval" || step.type === "decision") {
      pending.push(step)
      continue
    }
    if (step.type === "tool") {
      const name = step.toolName ?? "unknown"
      output[name] = [...(output[name] ?? []), pending]
      pending = []
      continue
    }
    pending = []
  }
  return output
}
