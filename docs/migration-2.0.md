# Migrating to `@raiton/agents` 0.3.0 / contract 2.0.0

**English** | [Français](./migration-2.0.fr.md)

Version `0.3.0` implements the `handoff`, `delegation`, `mcp-client` and
`mcp-server` capabilities, exhaustive strict replay and the reference SQL
adapter.

`CONTRACT_VERSION` moves from `1.0.0` to `2.0.0`: the adapter contract gains
four repositories. The other public contracts stay compatible.

## Custom adapters

Every `AgentsAdapter` must now expose:

```ts
readonly handoffs: Repository<AgentHandoff>
readonly delegations: Repository<DelegationTokenRecord>
readonly mcpServers: Repository<McpServerRegistration>
readonly mcpTools: Repository<McpToolSnapshot>
```

Two options:

1. **Generated adapter**: regenerate the plan and the skeleton.

   ```bash
   bunx raiton agent generate --orm <orm> --dialect <dialect>
   ```

   The `tables.ts` file and the manifest are updated; the new tables are
   `agent_handoffs`, `agent_delegations`, `agent_mcp_servers` and
   `agent_mcp_tools`.

2. **Manual adapter**: add the four repositories and their tables. The
   `Repository<T>` contract is unchanged. See `source/persistence/model.ts` for
   the canonical columns and `source/adapters/sql.ts` for a reference
   implementation.

## Configuration

The new blocks have safe defaults but can be set explicitly:

```json
{
  "handoff": {"maxDepth": 3, "budgetMode": "transfer", "failureOwner": "parent", "allowedTargets": []},
  "delegation": {"enabled": true, "ttlSeconds": 900, "audience": "raiton-agents", "issuer": "raiton-agents", "singleUse": true},
  "mcp": {
    "client": {"allowedTransports": ["memory", "http", "sse", "stdio"], "quotaPerMinute": 120, "schemaPolicy": "block"},
    "server": {"enabled": false, "rateLimitPerMinute": 60}
  }
}
```

The new security settings have safe defaults:

```json
{
  "traces": {"maxSteps": 1000},
  "tools": {"promptInjection": "block"}
}
```

An adapter that does not provide `compareAndSwap` still works with a
read-then-write fallback, but a concurrent deployment must implement it. The
same contract applies to `findOrCreate` for idempotency-key uniqueness.

CQRS surfaces no longer accept a client context. Mount a resolver:

```ts
createAgentKernel(config, {
  resolveContext: (payload) => ({tenantId: currentTenant(), principalId: currentPrincipal()}),
})
```

In production, provide `delegationSigningKey` through `AgentKernelOptions`
(sourced from `@raiton/vault`): the default key is generated per process and
cannot verify a token after a restart or on another instance.

## Added entities and columns

- `AgentRun`: `parentRunId`, `rootRunId`, `handoffDepth`, `ancestry`,
  `handoffTokens`, `handoffCost`, `toolHashes`, `payloadHash`, `turnCount`,
  `revision`, `leaseOwner`, `leaseExpiresAt`, `heartbeatAt`, `activeMs`,
  `limits`.
- `AgentTrace`: `version`, `previousTraceId`, `contentHash`. `run_id` is no
  longer unique: traces are append-only and one revision is stored per
  recording.
- `ToolDefinition`: `estimatedTokens`, `estimatedCost` for budget reservation.
- `ApprovalRequest`: `agentVersion`, `toolVersion`, `toolHash`, `schemaHash`,
  `argsHash`.
- `ToolDefinition`: `version`, `hash`, `egress`.
- `AgentTrace`: `model`, `toolHashes`.
- `AgentReplay`: `mode`, `status`, `pinned`, `manifest`, `details`.
- New entities: `AgentHandoff`, `DelegationToken`, `McpServer`, `McpTool`.

Columns are nullable or have defaults; an expand/contract migration remains
possible. No existing data is deleted.
