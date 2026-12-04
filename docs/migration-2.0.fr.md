# Migration vers `@raiton/agents` 0.3.0 / contrat 2.0.0

[English](./migration-2.0.md) | **Français**

La version `0.3.0` implémente les capacités `handoff`, `delegation`, `mcp-client`
et `mcp-server`, le replay strict exhaustif et l'adaptateur SQL de référence.

`CONTRACT_VERSION` passe de `1.0.0` à `2.0.0` : le contrat d'adaptateur gagne
quatre dépôts. Les autres contrats publics restent compatibles.

## Adaptateurs personnalisés

Tout `AgentsAdapter` doit maintenant exposer :

```ts
readonly handoffs: Repository<AgentHandoff>
readonly delegations: Repository<DelegationTokenRecord>
readonly mcpServers: Repository<McpServerRegistration>
readonly mcpTools: Repository<McpToolSnapshot>
```

Deux options :

1. **Adaptateur généré** : régénérer le plan et le squelette.

   ```bash
   bunx raiton agent generate --orm <orm> --dialect <dialect>
   ```

   Le fichier `tables.ts` et le manifeste sont mis à jour ; les nouvelles tables
   sont `agent_handoffs`, `agent_delegations`, `agent_mcp_servers` et
   `agent_mcp_tools`.

2. **Adaptateur manuel** : ajouter les quatre dépôts et leurs tables. Le contrat
   `Repository<T>` est inchangé. Voir `source/persistence/model.ts` pour les
   colonnes canoniques et `source/adapters/sql.ts` pour une implémentation de
   référence.

## Configuration

Les nouveaux blocs ont des valeurs par défaut sûres, mais peuvent être
explicites :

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

Les nouveaux réglages de sécurité ont des valeurs sûres :

```json
{
  "traces": {"maxSteps": 1000},
  "tools": {"promptInjection": "block"}
}
```

Un adaptateur qui ne fournit pas `compareAndSwap` fonctionne en repli
lecture-puis-écriture, mais un déploiement concurrent doit l'implémenter. Le même
contrat s'applique à `findOrCreate` pour l'unicité des clés d'idempotence.

Les surfaces CQRS n'acceptent plus de contexte client. Monter un résolveur :

```ts
createAgentKernel(config, {
  resolveContext: (payload) => ({tenantId: currentTenant(), principalId: currentPrincipal()}),
})
```

En production, fournir `delegationSigningKey` via `AgentKernelOptions` (source
`@raiton/vault`) : la clé par défaut est générée par processus et ne permet pas
de vérifier un jeton après redémarrage ou sur une autre instance.

## Entités et colonnes ajoutées

- `AgentRun` : `parentRunId`, `rootRunId`, `handoffDepth`, `ancestry`,
  `handoffTokens`, `handoffCost`, `toolHashes`, `payloadHash`, `turnCount`,
  `revision`, `leaseOwner`, `leaseExpiresAt`, `heartbeatAt`, `activeMs`,
  `limits`.
- `AgentTrace` : `version`, `previousTraceId`, `contentHash`. `run_id` n'est
  plus unique : les traces sont append-only, une révision par enregistrement.
- `ToolDefinition` : `estimatedTokens`, `estimatedCost` pour la réservation.
- `ApprovalRequest` : `agentVersion`, `toolVersion`, `toolHash`, `schemaHash`,
  `argsHash`.
- `ToolDefinition` : `version`, `hash`, `egress`.
- `AgentTrace` : `model`, `toolHashes`.
- `AgentReplay` : `mode`, `status`, `pinned`, `manifest`, `details`.
- Nouvelles entités : `AgentHandoff`, `DelegationToken`, `McpServer`, `McpTool`.

Les colonnes sont nullables ou ont une valeur par défaut ; une migration
expand/contract reste possible. Aucune donnée existante n'est supprimée.
