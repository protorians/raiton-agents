import type {
  AgentDefinition,
  AgentEvalBaseline,
  AgentEvalComparison,
  AgentEvalResult,
  AgentEvalRun,
  AgentRunOptions,
  AgentRunResult,
  AgentScenario,
  AgentsAdapter,
  AgentsConfig,
  DataClassification,
  EvalDatasetInfo,
  EvalExpectation,
  Repository,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {MemoryRepository} from "./adapters/memory.ts"
import {hashValue, redactValue, stableStringify} from "./utils/redact.ts"

export interface EvalRunner {
  run(agent: AgentDefinition, options: AgentRunOptions): Promise<AgentRunResult>
}

export interface EvalRunOptions {
  tenantId?: string | null
  baselineId?: string | null
  requireBaseline?: boolean
  publishBaseline?: boolean
  publishedBy?: string | null
  dataset?: Partial<EvalDatasetInfo>
}

interface Scored {
  score: number
  matcher: string
}

export class EvalService {
  private readonly baselineFallback = new MemoryRepository<AgentEvalBaseline>()

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
    private readonly runner: EvalRunner,
  ) {}

  private baselines(): Repository<AgentEvalBaseline> {
    return this.adapter.evalBaselines ?? this.baselineFallback
  }

  datasetInfo(input: unknown, override: Partial<EvalDatasetInfo> = {}): EvalDatasetInfo {
    const source = (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, any>
    const scenarios = Array.isArray(source.scenarios) ? source.scenarios : Array.isArray(input) ? input : []
    const id = String(override.id ?? source.id ?? source.name ?? "dataset")
    const version = String(override.version ?? source.version ?? "1")
    const classification = (override.classification ?? source.classification ?? "internal") as DataClassification
    if (!["public", "internal", "confidential", "personal", "secret"].includes(classification)) {
      throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {field: "classification", value: classification})
    }
    const hash = override.hash ?? source.hash ?? hashValue(scenarios)
    return {id, version, classification, hash}
  }

  parseScenarios(input: unknown): AgentScenario[] {
    const value = Array.isArray(input) ? input : (input as any)?.scenarios
    if (!Array.isArray(value) || value.length === 0) {
      throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {reason: "Un tableau non vide de scénarios est requis."})
    }
    return value.map((scenario: any, index: number) => {
      if (!scenario || typeof scenario.name !== "string" || typeof scenario.goal !== "string") {
        throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {index, reason: "name et goal sont requis."})
      }
      if (scenario.expectation && typeof scenario.expectation === "object" && scenario.expectation.regex) {
        try {
          new RegExp(String(scenario.expectation.regex))
        } catch {
          throw new AgentError(AGENT_ERRORS.EVAL_DATASET_INVALID, {index, reason: "regex invalide."})
        }
      }
      return {
        name: scenario.name,
        goal: scenario.goal,
        ...(scenario.input ? {input: scenario.input} : {}),
        ...(scenario.expected !== undefined ? {expected: String(scenario.expected)} : {}),
        ...(scenario.expectation !== undefined ? {expectation: scenario.expectation as EvalExpectation} : {}),
        ...(scenario.tools ? {tools: scenario.tools} : {}),
        ...(scenario.absentTools ? {absentTools: scenario.absentTools} : {}),
        ...(scenario.critical !== undefined ? {critical: Boolean(scenario.critical)} : {}),
        ...(scenario.principalId !== undefined ? {principalId: scenario.principalId} : {}),
        ...(scenario.tenantId !== undefined ? {tenantId: scenario.tenantId} : {}),
      }
    })
  }

  async run(agent: AgentDefinition, scenarios: AgentScenario[], options: EvalRunOptions = {}): Promise<AgentEvalRun> {
    const startedAt = new Date().toISOString()
    const dataset = this.datasetInfo(scenarios, options.dataset)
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
        const scored = this.score(answer, scenario, outcome)
        results.push({
          scenario: scenario.name,
          status: scored.score >= this.config.evals.threshold ? "passed" : "failed",
          answer,
          expected: scenario.expected ?? null,
          score: scored.score,
          tokens: outcome.run.tokens,
          cost: outcome.run.cost,
          durationMs: Date.now() - started,
          error: outcome.run.error ?? null,
          critical: Boolean(scenario.critical),
          matcher: scored.matcher,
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
          critical: Boolean(scenario.critical),
          matcher: "error",
        })
      }
    }
    const score = results.length === 0
      ? 0
      : results.reduce((total, result) => total + result.score, 0) / results.length
    const tokens = results.reduce((total, result) => total + result.tokens, 0)
    const cost = results.reduce((total, result) => total + result.cost, 0)
    const latencyMs = results.reduce((total, result) => total + result.durationMs, 0)

    const baseline = await this.findBaseline(agent, dataset, options)
    if (!baseline && (options.requireBaseline || this.config.evals.requireBaseline)) {
      throw new AgentError(AGENT_ERRORS.EVAL_BASELINE_MISSING, {
        agentId: agent.id,
        agentVersion: agent.version,
        dataset: dataset.id,
      })
    }
    const comparison = baseline
      ? this.compareBaseline(baseline, {score, cost, latencyMs, results})
      : null
    const status = score >= this.config.evals.threshold
      && (!comparison || comparison.regressions.length === 0)
      ? "passed"
      : "failed"

    const report = {
      agentId: agent.id,
      agentVersion: agent.version,
      dataset,
      status,
      score,
      tokens,
      cost,
      latencyMs,
      results,
      baselineId: baseline?.id ?? null,
      comparison,
    }
    const record = await this.adapter.evals.create({
      agentId: agent.id,
      agentVersion: agent.version,
      status,
      score,
      results,
      tokens,
      cost,
      startedAt,
      endedAt: new Date().toISOString(),
      tenantId: options.tenantId ?? null,
      dataset,
      baselineId: baseline?.id ?? null,
      comparison,
      reportHash: hashValue(redactValue(report)),
    } as any)
    if (options.publishBaseline) {
      await this.publishBaseline(record, dataset, options.publishedBy ?? null)
    }
    return record
  }

  private scoredExpectation(answer: string, expectation: EvalExpectation, outcome: AgentRunResult): Scored {
    const tools = outcome.steps.filter(step => step.type === "tool").map(step => step.toolName)
    if (typeof expectation === "string") {
      return {
        score: answer.toLocaleLowerCase().includes(expectation.toLocaleLowerCase()) ? 1 : 0,
        matcher: "contains",
      }
    }
    if (expectation.exact !== undefined) {
      return {score: answer === expectation.exact ? 1 : 0, matcher: "exact"}
    }
    if (expectation.regex !== undefined) {
      return {score: new RegExp(expectation.regex, "i").test(answer) ? 1 : 0, matcher: "regex"}
    }
    if (expectation.contains !== undefined) {
      return {
        score: answer.toLocaleLowerCase().includes(expectation.contains.toLocaleLowerCase()) ? 1 : 0,
        matcher: "contains",
      }
    }
    if (expectation.tool !== undefined) {
      return {score: tools.includes(expectation.tool) ? 1 : 0, matcher: "tool-used"}
    }
    if (expectation.absentTool !== undefined) {
      return {score: tools.includes(expectation.absentTool) ? 0 : 1, matcher: "tool-absent"}
    }
    return {score: 1, matcher: "status"}
  }

  private score(answer: string, scenario: AgentScenario, outcome: AgentRunResult): Scored {
    if (outcome.run.status !== "completed") return {score: 0, matcher: "status"}
    const expectation = scenario.expectation ?? scenario.expected
    if (expectation === undefined) {
      const missing = (scenario.absentTools ?? []).filter(tool =>
        outcome.steps.some(step => step.type === "tool" && step.toolName === tool))
      return {score: missing.length === 0 ? 1 : 0, matcher: "tool-absent"}
    }
    const scored = this.scoredExpectation(answer, expectation, outcome)
    if (scored.score < 1) return scored
    const missing = (scenario.absentTools ?? []).filter(tool =>
      outcome.steps.some(step => step.type === "tool" && step.toolName === tool))
    return missing.length === 0 ? scored : {score: 0, matcher: "tool-absent"}
  }

  private async findBaseline(
    agent: AgentDefinition,
    dataset: EvalDatasetInfo,
    options: EvalRunOptions,
  ): Promise<AgentEvalBaseline | null> {
    if (options.baselineId) {
      return this.baselines().findById(options.baselineId)
    }
    const all = await this.baselines().findMany(
      {agentId: agent.id, agentVersion: agent.version} as Partial<AgentEvalBaseline>,
      {orderBy: "createdAt", order: "desc"},
    )
    return all.find(baseline => baseline.dataset.id === dataset.id && baseline.dataset.version === dataset.version) ?? null
  }

  private compareBaseline(
    baseline: AgentEvalBaseline,
    current: {score: number; cost: number; latencyMs: number; results: AgentEvalResult[]},
  ): AgentEvalComparison {
    const regressions: string[] = []
    const byName = new Map(baseline.results.map(result => [result.scenario, result]))
    for (const result of current.results) {
      const previous = byName.get(result.scenario)
      if (!previous) continue
      const drop = previous.score - result.score
      if (drop > this.config.evals.regressionTolerance) regressions.push(result.scenario)
    }
    const baselineLatency = baseline.latencyMs
    return {
      baselineId: baseline.id,
      scoreDelta: current.score - baseline.score,
      costDelta: current.cost - baseline.cost,
      latencyDeltaMs: current.latencyMs - baselineLatency,
      regressions,
      threshold: this.config.evals.threshold,
    }
  }

  async publishBaseline(
    evaluation: AgentEvalRun,
    dataset: EvalDatasetInfo,
    publishedBy?: string | null,
  ): Promise<AgentEvalBaseline> {
    const latencyMs = evaluation.results.reduce((total, result) => total + result.durationMs, 0)
    return this.baselines().create({
      agentId: evaluation.agentId,
      agentVersion: evaluation.agentVersion,
      dataset,
      score: evaluation.score,
      tokens: evaluation.tokens,
      cost: evaluation.cost,
      latencyMs,
      results: evaluation.results.map(result => ({
        scenario: result.scenario,
        score: result.score,
        status: result.status,
        critical: Boolean(result.critical),
        durationMs: result.durationMs,
        cost: result.cost,
      })),
      publishedAt: new Date().toISOString(),
      publishedBy: publishedBy ?? null,
      tenantId: evaluation.tenantId ?? null,
    } as any)
  }

  baselineReport(evaluation: AgentEvalRun): Record<string, unknown> {
    const latencyMs = evaluation.results.reduce((total, result) => total + result.durationMs, 0)
    return {
      agentId: evaluation.agentId,
      agentVersion: evaluation.agentVersion,
      dataset: evaluation.dataset ?? null,
      status: evaluation.status,
      score: Math.round(evaluation.score * 1_000) / 1_000,
      cost: Math.round(evaluation.cost * 1_000_000) / 1_000_000,
      latencyMs,
      tokens: evaluation.tokens,
      baselineId: evaluation.baselineId ?? null,
      comparison: evaluation.comparison ?? null,
      reportHash: evaluation.reportHash ?? hashValue(redactValue(evaluation)),
      scenarios: evaluation.results
        .map(result => ({
          scenario: result.scenario,
          status: result.status,
          score: result.score,
          critical: Boolean(result.critical),
          matcher: result.matcher ?? null,
        }))
        .sort((a, b) => a.scenario.localeCompare(b.scenario)),
    }
  }

  /** Stable JSON report for CI (EVAL-008). */
  exportReport(evaluation: AgentEvalRun): string {
    return stableStringify(this.baselineReport(evaluation))
  }

  assertGate(evaluation: AgentEvalRun): void {
    if (!this.config.evals.gate) return
    const regressions = evaluation.comparison?.regressions ?? []
    if (evaluation.score < this.config.evals.threshold || regressions.length > 0) {
      throw new AgentError(AGENT_ERRORS.EVAL_GATE_FAILED, {
        score: evaluation.score,
        threshold: this.config.evals.threshold,
        baselineId: evaluation.baselineId ?? null,
        regressions,
        scenarios: evaluation.results.filter(result => result.status !== "passed").map(result => result.scenario),
      })
    }
  }

  async list(agentId?: string): Promise<AgentEvalRun[]> {
    const where = agentId ? {agentId} : {}
    return this.adapter.evals.findMany(where as Partial<AgentEvalRun>, {orderBy: "createdAt", order: "desc"})
  }

  async listBaselines(agentId?: string): Promise<AgentEvalBaseline[]> {
    const where = agentId ? {agentId} : {}
    return this.baselines().findMany(where as Partial<AgentEvalBaseline>, {orderBy: "createdAt", order: "desc"})
  }
}
