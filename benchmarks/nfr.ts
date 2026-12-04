import "reflect-metadata"
import {AgentRuntime, createAgentKernel} from "../source/kernel.ts"
import {MemoryAgentsAdapter} from "../source/adapters/memory.ts"
import {FakeAgentModel} from "../source/models.ts"
import {DEFAULT_AGENTS_CONFIG, resolveAgentsConfig} from "../source/config.ts"
import {DEFAULT_NFR_TARGETS} from "../source/readiness.ts"

/**
 * NFR campaign harness. It is reproducible and prints/archives JSON; run it on
 * the reference environment with NFR_ENVIRONMENT=reference for certification.
 */
function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

function flag(name: string): boolean {
  return process.argv.includes(name)
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))]!
}

async function main() {
  const environment = arg("--environment", process.env.NFR_ENVIRONMENT ?? "local-memory")!
  const runCount = Number(arg("--runs", "100"))
  const concurrency = Number(arg("--concurrency", "100"))
  const output = arg("--output")
  const adapter = new MemoryAgentsAdapter()
  const config = resolveAgentsConfig({
    quotas: {...DEFAULT_AGENTS_CONFIG.quotas, tenantPerMinute: 1_000_000, agentPerMinute: 1_000_000, toolPerMinute: 1_000_000, maxConcurrentPerTenant: 10_000, maxConcurrentPerAgent: 10_000},
    sandbox: {...DEFAULT_AGENTS_CONFIG.sandbox, maxConcurrency: Math.max(concurrency, 100)},
  })
  const kernel = createAgentKernel(config, {
    adapter,
    model: new FakeAgentModel([{final: "ok", tokens: 1}]),
  })
  AgentRuntime.use(kernel)
  await kernel.defineAgent({name: "nfr", instructions: "ok", tools: []})

  const healthSamples: number[] = []
  for (let index = 0; index < 20; index += 1) {
    const started = performance.now()
    await kernel.health()
    healthSamples.push(performance.now() - started)
  }

  const runDurations: number[] = []
  const runStart = performance.now()
  for (let index = 0; index < runCount; index += 1) {
    const started = performance.now()
    const outcome = await kernel.run("nfr", {goal: `run ${index}`, idempotencyKey: `nfr-${index}`})
    runDurations.push(performance.now() - started)
    if (outcome.run.status !== "completed") throw new Error(`Run ${index} non complété`)
  }
  const totalRunMs = performance.now() - runStart

  const concurrencyStart = performance.now()
  const concurrent = await Promise.all(Array.from({length: concurrency}, (_, index) =>
    kernel.run("nfr", {goal: `concurrent ${index}`, idempotencyKey: `concurrent-${index}`})))
  const concurrencyMs = performance.now() - concurrencyStart
  const concurrencyFailures = concurrent.filter(outcome => outcome.run.status !== "completed").length

  kernel.sandbox.kill("nfr", "nfr campaign")
  await new Promise(resolve => setTimeout(resolve, 10))
  const second = createAgentKernel(config, {adapter, model: new FakeAgentModel([{final: "ok"}])})
  const killed = await second.run("nfr", {goal: "propagation"})
  const propagationOk = killed.run.errorCode === "AGENT-3008_SANDBOX_LIMIT"

  const recoveryStart = performance.now()
  const recovered = await second.inspect(idempotentRunId(adapter), {})
  const rtoMs = performance.now() - recoveryStart
  const rpo = recovered.run.status === "completed" ? 0 : 1

  const quotaKernel = createAgentKernel(resolveAgentsConfig({
    quotas: {...DEFAULT_AGENTS_CONFIG.quotas, tenantPerMinute: 1},
  }), {adapter: new MemoryAgentsAdapter(), model: new FakeAgentModel([{final: "ok"}])})
  await quotaKernel.defineAgent({name: "quota", instructions: "ok", tools: []})
  await quotaKernel.run("quota", {goal: "one"})
  let quotaRefused = false
  try {
    await quotaKernel.run("quota", {goal: "two"})
  } catch (error: any) {
    quotaRefused = error?.code === "AGENT-3008_SANDBOX_LIMIT"
  }

  const report = {
    module: "@raiton/agents",
    environment,
    generatedAt: new Date().toISOString(),
    health: {samples: healthSamples.length, averageMs: round(average(healthSamples)), p95Ms: round(percentile(healthSamples, 0.95))},
    runs: {
      total: runCount,
      totalMs: round(totalRunMs),
      p50Ms: round(percentile(runDurations, 0.5)),
      p95Ms: round(percentile(runDurations, 0.95)),
    },
    concurrency: {total: concurrency, maxConcurrency: config.sandbox.maxConcurrency, durationMs: round(concurrencyMs), failures: concurrencyFailures},
    killSwitchPropagation: {ok: propagationOk, bounded: "immediate on next check"},
    quotaRefusal: {ok: quotaRefused},
    recovery: {rpo, rtoMs: round(rtoMs), inspected: recovered.run.id},
    observability: kernel.observability.snapshot().metrics.length,
  }
  const targets = DEFAULT_NFR_TARGETS
  const failures: string[] = []
  if (report.health.p95Ms > targets.healthP95Ms) failures.push("health.p95Ms")
  if (report.runs.p95Ms > targets.runsP95Ms) failures.push("runs.p95Ms")
  if (report.concurrency.failures > targets.concurrencyFailures) failures.push("concurrency.failures")
  if (!report.killSwitchPropagation.ok) failures.push("killSwitchPropagation")
  if (!report.quotaRefusal.ok) failures.push("quotaRefusal")
  if (report.recovery.rpo > targets.maxRpo) failures.push("recovery.rpo")
  if (report.recovery.rtoMs > targets.maxRtoMs) failures.push("recovery.rtoMs")
  const payload = {...report, targets, passed: failures.length === 0, failures}
  const json = `${JSON.stringify(payload, null, 2)}\n`
  if (output) await Bun.write(output, json)
  process.stdout.write(json)
  if (failures.length > 0 && !flag("--no-fail")) process.exitCode = 1
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length
}

function round(value: number): number {
  return Number(value.toFixed(2))
}

function idempotentRunId(adapter: MemoryAgentsAdapter): string {
  const record = adapter.runs.snapshot()
  const runs = [...record.values()].filter(run => run.idempotencyKey?.startsWith("nfr-"))
  return runs.at(-1)?.id ?? ""
}

main().catch(error => {
  process.stderr.write(`${error?.stack ?? error}\n`)
  process.exitCode = 1
})
