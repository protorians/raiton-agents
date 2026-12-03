import type {
  AgentDefinition,
  AgentEvalResult,
  AgentEvalRun,
  AgentRunOptions,
  AgentRunResult,
  AgentScenario,
  AgentsAdapter,
  AgentsConfig,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"

export interface EvalRunner {
  run(agent: AgentDefinition, options: AgentRunOptions): Promise<AgentRunResult>
}

export class EvalService {
  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
    private readonly runner: EvalRunner,
  ) {}

  parseScenarios(input: unknown): AgentScenario[] {
    const value = Array.isArray(input) ? input : (input as any)?.scenarios
    if (!Array.isArray(value) || value.length === 0) {
      throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {reason: "Un tableau non vide de scénarios est requis."})
    }
    return value.map((scenario: any, index: number) => {
      if (!scenario || typeof scenario.name !== "string" || typeof scenario.goal !== "string") {
        throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {index, reason: "name et goal sont requis."})
      }
      return {
        name: scenario.name,
        goal: scenario.goal,
        ...(scenario.input ? {input: scenario.input} : {}),
        ...(scenario.expected !== undefined ? {expected: String(scenario.expected)} : {}),
        ...(scenario.tools ? {tools: scenario.tools} : {}),
        ...(scenario.principalId !== undefined ? {principalId: scenario.principalId} : {}),
        ...(scenario.tenantId !== undefined ? {tenantId: scenario.tenantId} : {}),
      }
    })
  }

  async run(agent: AgentDefinition, scenarios: AgentScenario[], options: {tenantId?: string | null} = {}): Promise<AgentEvalRun> {
    const startedAt = new Date().toISOString()
    const results: AgentEvalResult[] = []
    for (const scenario of scenarios) {
      const started = Date.now()
      try {
        const outcome = await this.runner.run(agent, {
          goal: scenario.goal,
          input: scenario.input,
          principalId: scenario.principalId,
          tenantId: scenario.tenantId ?? options.tenantId,
        })
        const answer = outcome.result ?? ""
        const score = this.score(answer, scenario.expected, outcome)
        results.push({
          scenario: scenario.name,
          status: score >= this.config.evals.threshold ? "passed" : "failed",
          answer,
          expected: scenario.expected ?? null,
          score,
          tokens: outcome.run.tokens,
          cost: outcome.run.cost,
          durationMs: Date.now() - started,
          error: outcome.run.error ?? null,
        })
      } catch (error: any) {
        results.push({
          scenario: scenario.name,
          status: "error",
          answer: null,
          expected: scenario.expected ?? null,
          score: 0,
          tokens: 0,
          cost: 0,
          durationMs: Date.now() - started,
          error: error?.message ?? String(error),
        })
      }
    }
    const score = results.length === 0
      ? 0
      : results.reduce((total, result) => total + result.score, 0) / results.length
    const record = await this.adapter.evals.create({
      agentId: agent.id,
      agentVersion: agent.version,
      status: score >= this.config.evals.threshold ? "passed" : "failed",
      score,
      results,
      tokens: results.reduce((total, result) => total + result.tokens, 0),
      cost: results.reduce((total, result) => total + result.cost, 0),
      startedAt,
      endedAt: new Date().toISOString(),
      tenantId: options.tenantId ?? null,
    } as any)
    return record
  }

  private score(answer: string, expected: string | undefined, outcome: AgentRunResult): number {
    if (outcome.run.status !== "completed") return 0
    if (!expected) return 1
    return answer.toLocaleLowerCase().includes(expected.toLocaleLowerCase()) ? 1 : 0
  }

  assertGate(evaluation: AgentEvalRun): void {
    if (!this.config.evals.gate) return
    if (evaluation.score < this.config.evals.threshold) {
      throw new AgentError(AGENT_ERRORS.EVAL_GATE_FAILED, {
        score: evaluation.score,
        threshold: this.config.evals.threshold,
        scenarios: evaluation.results.filter(result => result.status !== "passed").map(result => result.scenario),
      })
    }
  }

  async list(agentId?: string): Promise<AgentEvalRun[]> {
    const where = agentId ? {agentId} : {}
    return this.adapter.evals.findMany(where as Partial<AgentEvalRun>, {orderBy: "createdAt", order: "desc"})
  }
}
