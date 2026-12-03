/**
 * Canonical persistence model of @raiton/agents.
 *
 * The core never imports an ORM. Generated adapters map these entities to the
 * host project's database through the AgentsAdapter contract.
 */

export type ColumnType = "uuid" | "text" | "integer" | "real" | "json" | "timestamp" | "boolean"

export interface ColumnDefinition {
  name: string
  type: ColumnType
  nullable?: boolean
  primary?: boolean
  indexed?: boolean
  unique?: boolean
  default?: string
}

export interface EntityDefinition {
  entity: string
  table: string
  description: string
  columns: ColumnDefinition[]
  indexes?: string[][]
}

const base: ColumnDefinition[] = [
  {name: "id", type: "uuid", primary: true},
  {name: "created_at", type: "timestamp"},
  {name: "updated_at", type: "timestamp"},
]

const tenant: ColumnDefinition = {name: "tenant_id", type: "text", nullable: true, indexed: true}

export const CANONICAL_ENTITIES: EntityDefinition[] = [
  {
    entity: "AgentDefinition",
    table: "agents",
    description: "Définition active d'un agent, versionnée et possédée.",
    columns: [
      ...base,
      {name: "name", type: "text", unique: true, indexed: true},
      {name: "description", type: "text"},
      {name: "instructions", type: "text"},
      {name: "model", type: "text"},
      {name: "version", type: "integer"},
      {name: "status", type: "text", indexed: true},
      {name: "tools", type: "json"},
      {name: "memory", type: "json"},
      {name: "planning", type: "json"},
      {name: "budget", type: "json"},
      {name: "approval", type: "json"},
      {name: "scopes", type: "json"},
      {name: "owner_id", type: "text", nullable: true, indexed: true},
      tenant,
      {name: "source", type: "text", nullable: true},
      {name: "metadata", type: "json", nullable: true},
    ],
  },
  {
    entity: "AgentVersion",
    table: "agent_versions",
    description: "Snapshot immuable d'une définition publiée.",
    columns: [
      ...base,
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "name", type: "text", indexed: true},
      {name: "version", type: "integer"},
      {name: "status", type: "text"},
      {name: "snapshot", type: "json"},
      {name: "hash", type: "text"},
      {name: "published_at", type: "timestamp", nullable: true},
      {name: "published_by", type: "text", nullable: true},
    ],
    indexes: [["agent_id", "version"]],
  },
  {
    entity: "AgentRun",
    table: "agent_runs",
    description: "Exécution d'un agent avec état, coût et corrélateur.",
    columns: [
      ...base,
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "agent_name", type: "text"},
      {name: "agent_version", type: "integer"},
      {name: "goal", type: "text"},
      {name: "input", type: "json"},
      {name: "status", type: "text", indexed: true},
      {name: "result", type: "text", nullable: true},
      {name: "error", type: "text", nullable: true},
      {name: "error_code", type: "text", nullable: true},
      {name: "tokens", type: "integer"},
      {name: "cost", type: "real"},
      {name: "currency", type: "text"},
      {name: "step_count", type: "integer"},
      {name: "tool_call_count", type: "integer"},
      {name: "principal_id", type: "text", nullable: true, indexed: true},
      {name: "actor_id", type: "text", nullable: true, indexed: true},
      tenant,
      {name: "correlation_id", type: "text", nullable: true, indexed: true},
      {name: "trace_id", type: "text"},
      {name: "idempotency_key", type: "text", nullable: true, indexed: true},
      {name: "started_at", type: "timestamp"},
      {name: "ended_at", type: "timestamp", nullable: true},
    ],
    indexes: [["agent_id", "idempotency_key"]],
  },
  {
    entity: "AgentStep",
    table: "agent_steps",
    description: "Étape d'une trajectoire : pensée, outil, observation, décision.",
    columns: [
      ...base,
      {name: "run_id", type: "uuid", indexed: true},
      {name: "index", type: "integer"},
      {name: "type", type: "text", indexed: true},
      {name: "content", type: "text"},
      {name: "tool_name", type: "text", nullable: true},
      {name: "tool_args", type: "json", nullable: true},
      {name: "tool_result", type: "json", nullable: true},
      {name: "decision", type: "text", nullable: true},
      {name: "duration_ms", type: "integer"},
      {name: "tokens", type: "integer"},
      {name: "cost", type: "real"},
      tenant,
    ],
    indexes: [["run_id", "index"]],
  },
  {
    entity: "ToolDefinition",
    table: "tools",
    description: "Outil exécutable, schéma, scopes et sensibilité.",
    columns: [
      ...base,
      {name: "name", type: "text", unique: true, indexed: true},
      {name: "description", type: "text"},
      {name: "input_schema", type: "json"},
      {name: "output_schema", type: "json", nullable: true},
      {name: "scopes", type: "json"},
      {name: "sensitive", type: "boolean"},
      {name: "source", type: "text"},
      {name: "enabled", type: "boolean", indexed: true},
      {name: "timeout_ms", type: "integer", nullable: true},
      {name: "metadata", type: "json", nullable: true},
    ],
  },
  {
    entity: "ToolInvocation",
    table: "tool_invocations",
    description: "Appel d'outil audité avec décision d'autorisation.",
    columns: [
      ...base,
      {name: "run_id", type: "uuid", indexed: true},
      {name: "step_id", type: "uuid", nullable: true},
      {name: "tool_name", type: "text", indexed: true},
      {name: "args", type: "json"},
      {name: "result", type: "json", nullable: true},
      {name: "error", type: "text", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "scopes", type: "json"},
      {name: "decision", type: "text"},
      {name: "duration_ms", type: "integer"},
      tenant,
    ],
  },
  {
    entity: "MemoryRecord",
    table: "memories",
    description: "Souvenir de conversation ou de long terme isolé par principal et tenant.",
    columns: [
      ...base,
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "scope", type: "text", indexed: true},
      {name: "key", type: "text", indexed: true},
      {name: "content", type: "json"},
      {name: "principal_id", type: "text", nullable: true, indexed: true},
      tenant,
      {name: "expires_at", type: "timestamp", nullable: true},
      {name: "metadata", type: "json", nullable: true},
    ],
    indexes: [["agent_id", "scope", "key", "tenant_id", "principal_id"]],
  },
  {
    entity: "ApprovalRequest",
    table: "approvals",
    description: "Demande d'approbation humaine et décision traçable.",
    columns: [
      ...base,
      {name: "run_id", type: "uuid", indexed: true},
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "step_id", type: "uuid", nullable: true},
      {name: "tool_name", type: "text"},
      {name: "args", type: "json"},
      {name: "status", type: "text", indexed: true},
      {name: "requested_by", type: "text", nullable: true},
      {name: "requested_at", type: "timestamp"},
      {name: "expires_at", type: "timestamp", indexed: true},
      {name: "decided_by", type: "text", nullable: true},
      {name: "decided_at", type: "timestamp", nullable: true},
      {name: "reason", type: "text", nullable: true},
      tenant,
    ],
  },
  {
    entity: "AgentIdentity",
    table: "agent_identities",
    description: "Principal d'agent, scopes, budget et statut.",
    columns: [
      ...base,
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "principal_id", type: "text", indexed: true},
      {name: "owner_id", type: "text", indexed: true},
      tenant,
      {name: "scopes", type: "json"},
      {name: "budget", type: "json"},
      {name: "status", type: "text", indexed: true},
      {name: "expires_at", type: "timestamp", nullable: true},
    ],
    indexes: [["agent_id", "principal_id", "tenant_id"]],
  },
  {
    entity: "AgentTrace",
    table: "agent_traces",
    description: "Trace complète, masquée et rejouable.",
    columns: [
      ...base,
      {name: "run_id", type: "uuid", unique: true, indexed: true},
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "agent_version", type: "integer"},
      {name: "status", type: "text"},
      {name: "steps", type: "json"},
      {name: "redacted", type: "boolean"},
      {name: "tokens", type: "integer"},
      {name: "cost", type: "real"},
      tenant,
    ],
  },
  {
    entity: "AgentReplay",
    table: "agent_replays",
    description: "Replay d'une exécution et différences constatées.",
    columns: [
      ...base,
      {name: "run_id", type: "uuid", indexed: true},
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "agent_version", type: "integer"},
      {name: "replayed_at", type: "timestamp"},
      {name: "differences", type: "json"},
      {name: "trace", type: "json"},
    ],
  },
  {
    entity: "AgentEvalRun",
    table: "agent_eval_runs",
    description: "Évaluation d'un agent sur un jeu de scénarios.",
    columns: [
      ...base,
      {name: "agent_id", type: "uuid", indexed: true},
      {name: "agent_version", type: "integer"},
      {name: "status", type: "text"},
      {name: "score", type: "real"},
      {name: "results", type: "json"},
      {name: "tokens", type: "integer"},
      {name: "cost", type: "real"},
      {name: "started_at", type: "timestamp"},
      {name: "ended_at", type: "timestamp", nullable: true},
      tenant,
    ],
  },
]

export const CANONICAL_ENTITIES_BY_NAME = Object.fromEntries(
  CANONICAL_ENTITIES.map(entity => [entity.entity, entity]),
) as Record<string, EntityDefinition>
