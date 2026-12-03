import "reflect-metadata"
import {AgentKernel, AgentRuntime, createAgentKernel, type AgentKernelOptions} from "../source/kernel.ts"
import {MemoryAgentsAdapter} from "../source/adapters/memory.ts"
import {IMPLEMENTED_CAPABILITIES, type AgentDefinitionInput, type AgentsConfigInput, type CapabilityId} from "../source/types.ts"

export const ALL_CAPABILITIES: CapabilityId[] = [...IMPLEMENTED_CAPABILITIES]

export function config(input: AgentsConfigInput = {}): AgentsConfigInput {
  return {
    mode: "single",
    capabilities: ALL_CAPABILITIES,
    defaultModel: "fake-agent",
    ...input,
  }
}

export async function makeKernel(input: AgentsConfigInput = {}, options: AgentKernelOptions = {}): Promise<AgentKernel> {
  AgentRuntime.reset()
  const kernel = createAgentKernel(config(input), {
    adapter: new MemoryAgentsAdapter(),
    ...options,
  })
  AgentRuntime.use(kernel)
  await kernel.seed()
  return kernel
}

export function agentInput(overrides: Partial<AgentDefinitionInput> = {}): AgentDefinitionInput {
  const {name = "assistant", ...rest} = overrides
  return {
    name,
    description: "Agent de test",
    instructions: "Réponds de façon concise.",
    tools: [],
    ...rest,
  }
}

export function clean(): void {
  AgentRuntime.reset()
}
