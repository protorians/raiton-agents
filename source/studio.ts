import type {AgentsConfig, CapabilityId} from "./types.ts"
import {AGENT_CONTRACTS} from "./cqrs/contracts.ts"

export interface StudioField {
  name: string
  type: "string" | "number" | "boolean" | "datetime" | "json" | "array"
  labels: {fr: string; en: string}
  pii?: boolean
  masked?: boolean
}

export interface StudioAction {
  name: string
  labels: {fr: string; en: string}
  operation: string
  scopes: string[]
  destructive?: boolean
  confirmation?: {fr: string; en: string}
}

export interface StudioResource {
  name: string
  labels: {fr: string; en: string}
  description: {fr: string; en: string}
  capability: CapabilityId | "governance"
  fields: StudioField[]
  actions: StudioAction[]
  accessibility: {level: "WCAG2.2-AA"; keyboard: boolean; labelsLocalizable: boolean}
}

/**
 * Studio resources generated from the same contracts as REST/CQRS. No second
 * admin UI and no second source of truth (FR-026, NFR-011).
 */
export function buildStudioResources(config: AgentsConfig): StudioResource[] {
  const has = (capability: CapabilityId): boolean => config.capabilities.includes(capability)
  const resources: StudioResource[] = [
    {
      name: "agents",
      labels: {fr: "Agents", en: "Agents"},
      description: {fr: "Liste, détail et cycle de vie des agents.", en: "List, detail and lifecycle of agents."},
      capability: "definitions",
      fields: [
        {name: "id", type: "string", labels: {fr: "Identifiant", en: "Identifier"}},
        {name: "name", type: "string", labels: {fr: "Nom", en: "Name"}},
        {name: "status", type: "string", labels: {fr: "Statut", en: "Status"}},
        {name: "version", type: "number", labels: {fr: "Version", en: "Version"}},
        {name: "tools", type: "array", labels: {fr: "Outils", en: "Tools"}},
      ],
      actions: [
        {name: "list", labels: {fr: "Lister", en: "List"}, operation: "agent.list", scopes: ["agents:read"]},
        {name: "run", labels: {fr: "Exécuter", en: "Run"}, operation: "agent.run", scopes: ["agents:run"]},
      ],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
    {
      name: "runs",
      labels: {fr: "Exécutions", en: "Runs"},
      description: {fr: "Inspection, annulation et replay des exécutions.", en: "Inspect, cancel and replay runs."},
      capability: "planning",
      fields: [
        {name: "id", type: "string", labels: {fr: "Identifiant", en: "Identifier"}},
        {name: "agentName", type: "string", labels: {fr: "Agent", en: "Agent"}},
        {name: "status", type: "string", labels: {fr: "Statut", en: "Status"}},
        {name: "tokens", type: "number", labels: {fr: "Tokens", en: "Tokens"}},
        {name: "cost", type: "number", labels: {fr: "Coût", en: "Cost"}},
      ],
      actions: [
        {name: "list", labels: {fr: "Lister", en: "List"}, operation: "agent.runs", scopes: ["agents:read"]},
        {name: "inspect", labels: {fr: "Inspecter", en: "Inspect"}, operation: "agent.inspect", scopes: ["agents:read"]},
        {name: "trace", labels: {fr: "Trace", en: "Trace"}, operation: "agent.trace", scopes: ["agents:read"]},
        {name: "cancel", labels: {fr: "Annuler", en: "Cancel"}, operation: "agent.cancel", scopes: ["agents:control"], destructive: true, confirmation: {fr: "Confirmer l'annulation du run ?", en: "Cancel this run?"}},
        {name: "replay", labels: {fr: "Rejouer", en: "Replay"}, operation: "agent.replay", scopes: ["agents:replay"]},
      ],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
    {
      name: "approvals",
      labels: {fr: "Approbations", en: "Approvals"},
      description: {fr: "File d'approbation humaine liée à l'action exacte.", en: "Human approval queue bound to the exact action."},
      capability: "human-in-the-loop",
      fields: [
        {name: "id", type: "string", labels: {fr: "Identifiant", en: "Identifier"}},
        {name: "toolName", type: "string", labels: {fr: "Outil", en: "Tool"}},
        {name: "status", type: "string", labels: {fr: "Statut", en: "Status"}},
        {name: "expiresAt", type: "datetime", labels: {fr: "Expire le", en: "Expires at"}},
      ],
      actions: [
        {name: "list", labels: {fr: "Lister", en: "List"}, operation: "agent.approvals", scopes: ["agents:read"]},
        {name: "approve", labels: {fr: "Approuver", en: "Approve"}, operation: "agent.approve", scopes: ["agents:approve"]},
        {name: "deny", labels: {fr: "Refuser", en: "Deny"}, operation: "agent.approve", scopes: ["agents:approve"], destructive: true, confirmation: {fr: "Confirmer le refus ?", en: "Confirm denial?"}},
      ],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
  ]
  if (has("traces")) {
    resources.push({
      name: "traces",
      labels: {fr: "Traces", en: "Traces"},
      description: {fr: "Traces append-only et vérification de hash.", en: "Append-only traces and hash verification."},
      capability: "traces",
      fields: [
        {name: "runId", type: "string", labels: {fr: "Run", en: "Run"}},
        {name: "version", type: "number", labels: {fr: "Révision", en: "Revision"}},
        {name: "contentHash", type: "string", labels: {fr: "Hash", en: "Hash"}},
      ],
      actions: [{name: "verify", labels: {fr: "Vérifier", en: "Verify"}, operation: "agent.trace", scopes: ["agents:read"]}],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    })
  }
  if (has("evals")) {
    resources.push({
      name: "evaluations",
      labels: {fr: "Évaluations", en: "Evaluations"},
      description: {fr: "Baselines, comparaisons et portes de non-régression.", en: "Baselines, comparisons and regression gates."},
      capability: "evals",
      fields: [
        {name: "score", type: "number", labels: {fr: "Score", en: "Score"}},
        {name: "status", type: "string", labels: {fr: "Statut", en: "Status"}},
        {name: "baselineId", type: "string", labels: {fr: "Baseline", en: "Baseline"}},
      ],
      actions: [{name: "evaluate", labels: {fr: "Évaluer", en: "Evaluate"}, operation: "agent.eval", scopes: ["agents:run"]}],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    })
  }
  resources.push(
    {
      name: "kill-switches",
      labels: {fr: "Arrêts d'urgence", en: "Kill switches"},
      description: {fr: "Kill switches durables et preuve de propagation.", en: "Durable kill switches and propagation proof."},
      capability: "sandbox",
      fields: [
        {name: "target", type: "string", labels: {fr: "Cible", en: "Target"}},
        {name: "scope", type: "string", labels: {fr: "Portée", en: "Scope"}},
        {name: "activatedAt", type: "datetime", labels: {fr: "Activé le", en: "Activated at"}},
      ],
      actions: [
        {name: "list", labels: {fr: "Lister", en: "List"}, operation: "agent.diagnostics", scopes: ["agents:read"]},
        {name: "kill", labels: {fr: "Arrêter", en: "Kill"}, operation: "agent.kill", scopes: ["agents:control"], destructive: true, confirmation: {fr: "Activer l'arrêt d'urgence ?", en: "Activate the kill switch?"}},
        {name: "revive", labels: {fr: "Réactiver", en: "Revive"}, operation: "agent.revive", scopes: ["agents:control"]},
      ],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
    {
      name: "quotas",
      labels: {fr: "Quotas", en: "Quotas"},
      description: {fr: "Occupation des quotas par tenant, agent et outil.", en: "Quota usage per tenant, agent and tool."},
      capability: "sandbox",
      fields: [
        {name: "active", type: "number", labels: {fr: "Actifs", en: "Active"}},
        {name: "maxConcurrency", type: "number", labels: {fr: "Concurrence max", en: "Max concurrency"}},
      ],
      actions: [{name: "inspect", labels: {fr: "Inspecter", en: "Inspect"}, operation: "agent.diagnostics", scopes: ["agents:read"]}],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
    {
      name: "audit",
      labels: {fr: "Piste d'audit", en: "Audit trail"},
      description: {fr: "Chaîne de hachage, vérification et export.", en: "Hash chain, verification and export."},
      capability: "governance",
      fields: [
        {name: "sequence", type: "number", labels: {fr: "Séquence", en: "Sequence"}},
        {name: "action", type: "string", labels: {fr: "Action", en: "Action"}},
        {name: "hash", type: "string", labels: {fr: "Hash", en: "Hash"}},
      ],
      actions: [{name: "verify", labels: {fr: "Vérifier", en: "Verify"}, operation: "agent.audit.verify", scopes: ["agents:read"]}],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
    {
      name: "governance",
      labels: {fr: "Gouvernance", en: "Governance"},
      description: {fr: "Rétention, legal hold et demandes DSR.", en: "Retention, legal hold and DSR requests."},
      capability: "governance",
      fields: [
        {name: "entity", type: "string", labels: {fr: "Entité", en: "Entity"}},
        {name: "retentionDays", type: "number", labels: {fr: "Rétention (jours)", en: "Retention (days)"}},
        {name: "classification", type: "string", labels: {fr: "Classification", en: "Classification"}},
      ],
      actions: [
        {name: "purge", labels: {fr: "Purger", en: "Purge"}, operation: "agent.retention.purge", scopes: ["agents:control"], destructive: true, confirmation: {fr: "Confirmer la purge des données expirées ?", en: "Purge expired data?"}},
        {name: "dsr", labels: {fr: "Export DSR", en: "DSR export"}, operation: "agent.dsr.export", scopes: ["agents:control"]},
      ],
      accessibility: {level: "WCAG2.2-AA", keyboard: true, labelsLocalizable: true},
    },
  )
  return resources
}

export function studioContractNames(): string[] {
  return AGENT_CONTRACTS.map(contract => contract.name)
}
