import {CONFIG_VERSION, CONTRACT_VERSION, DEFAULT_AGENTS_CONFIG} from "./config.ts"
import {AGENT_CONTRACTS} from "./cqrs/contracts.ts"
import {AGENT_EVENTS} from "./events.ts"
import {AGENT_ERRORS} from "./errors.ts"
import {CAPABILITY_DEFINITIONS} from "./types.ts"
import {buildStudioResources} from "./studio.ts"

/**
 * Deterministic contract snapshot used by CI. It contains no secret and no
 * environment-specific value; a change here is a public contract change.
 */
export function contractSnapshot(): Record<string, unknown> {
  return {
    module: "@raiton/agents",
    contractVersion: CONTRACT_VERSION,
    configVersion: CONFIG_VERSION,
    capabilities: CAPABILITY_DEFINITIONS.map(definition => ({
      id: definition.id,
      code: definition.code,
      requires: [...definition.requires],
      service: definition.service,
    })),
    contracts: AGENT_CONTRACTS
      .map(contract => ({name: contract.name, version: contract.version}))
      .sort((left, right) => left.name.localeCompare(right.name)),
    events: Object.values(AGENT_EVENTS)
      .map((event: any) => ({name: event.name, version: event.version}))
      .sort((left: any, right: any) => left.name.localeCompare(right.name)),
    errors: Object.values(AGENT_ERRORS)
      .map(error => ({code: error.code, status: error.status, retryable: error.retryable}))
      .sort((left, right) => left.code.localeCompare(right.code)),
    studio: buildStudioResources(DEFAULT_AGENTS_CONFIG).map(resource => ({
      name: resource.name,
      capability: resource.capability,
      actions: resource.actions.map(action => ({name: action.name, operation: action.operation})).sort((a, b) => a.name.localeCompare(b.name)),
    })),
    routes: [
      "GET /agents/health",
      "GET /agents/diagnostics",
      "GET /agents/capabilities",
      "GET /agents/definitions",
      "GET /agents/runs",
      "GET /agents/runs/:id",
      "POST /agents/run",
      "GET /agents/approvals",
      "POST /agents/approvals/:id/decide",
      "POST /agents/runs/:id/cancel",
      "POST /agents/replay",
      "POST /agents/handoff",
      "GET /agents/handoffs",
      "GET /agents/delegations",
      "POST /agents/delegations",
      "POST /agents/delegations/revoke",
      "GET /agents/mcp/servers",
      "POST /agents/mcp/servers",
      "POST /agents/mcp/discover",
      "POST /agents/mcp/call",
      "POST /agents/kill",
      "POST /agents/revive",
      "GET /agents/audit",
      "GET /agents/retention",
      "POST /agents/retention/purge",
      "POST /agents/dsr",
      "GET /agents/studio",
      "GET /agents/outbox",
      "POST /agents/readiness",
      "POST /agents/eval",
    ],
    commands: [
      "agent init", "agent doctor", "agent diagnostics", "agent capabilities", "agent list",
      "agent new", "agent run", "agent inspect", "agent eval", "agent replay", "agent handoff",
      "agent delegate", "agent revoke-delegation", "agent generate", "agent kill", "agent revive",
      "agent audit", "agent retention", "agent dsr", "agent decide", "agent attest", "agent readiness",
      "agent studio", "agent outbox",
      "agent mcp trust", "agent mcp discover", "agent mcp call", "agent mcp list", "agent serve",
    ],
    graphql: {
      queries: ["agents", "runs", "inspectRun", "approvals", "trace", "evaluations", "diagnostics", "auditTrail", "retention", "readiness"],
      mutations: ["runAgent", "approveAgent", "cancelRun", "replayRun", "evaluateAgent", "activateKillSwitch", "releaseKillSwitch", "dsrExport"],
    },
  }
}

export function stableContractSnapshot(): string {
  return `${JSON.stringify(contractSnapshot(), null, 2)}\n`
}
