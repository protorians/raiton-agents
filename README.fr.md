# `@raiton/agents` — runtime d'agents

> Agents déployables, outils, mémoire, planification, identité, approbations, traces et évaluations pour Raiton.

[English](./README.md) | **Français**

**Famille** : IA & Agents  
**Framework cible** : Raiton `6.22.0-beta.48` (`>=6.22.0-beta.48 <7.0.0`)  
**Contrat** : `2.0.0` — voir le [guide de migration 2.0](./docs/migration-2.0.fr.md)

## Rôle

`@raiton/agents` transforme les briques Raiton (MCP, artifacts, DI, CQRS, events, queues, debug) en runtime d'agents. Un agent est un artifact `*.agent.ts` versionné : il découvre des outils, planifie une trajectoire bornée, utilise une mémoire, délègue, demande une approbation humaine et expose ses propres outils MCP. Le module ne remplace ni la gateway `@raiton/ai`, ni le RAG `@raiton/knowledge`, ni les workflows durables `@raiton/workflow`.

## Démarrage hors ligne (sans clé)

```bash
bun add @raiton/agents
bunx raiton agent init --preset local
bunx raiton agent doctor
bunx raiton agent run assistant "Dis bonjour"
bunx raiton agent eval assistant --dataset ./agents/evals/demo.json
```

`init` produit une configuration versionnable, un plugin Raiton, un `main.console.ts`, un agent décoré d'exemple, un jeu d'évaluation et un plan de persistance optionnel. Le `FakeAgentModel` fourni rend le golden path déterministe et sans réseau.

## Capacités

| Capacité | Statut en `0.4.0` | Description |
|---|---|---|
| `foundation` | ✅ | Noyau, configuration validée, adaptateur mémoire, plugin, diagnostic et migrations. |
| `definitions` | ✅ | Artifacts `*.agent.ts`, `@Agent`/`@Tool`/`@Memory`, versions immuables et harvester. |
| `tools` | ✅ | Registre d'outils, validation JSON Schema, scopes, permissions et appels audités. |
| `memory` | ✅ | Mémoire de conversation et long terme, isolation tenant/principal et rétention. |
| `planning` | ✅ | Boucle ReAct bornée : pensée, outil, observation, décision, réponse finale. |
| `identity` | ✅ | Principal d'agent, propriétaire, scopes, budget, tenant et statut. |
| `human-in-the-loop` | ✅ | Suspension, demande d'approbation, expiration, décision et reprise. |
| `sandbox` | ✅ | Liste de refus, limites de scopes, budgets, timeouts et arrêt d'urgence. |
| `traces` | ✅ | Timeline horodatée, masquage, coût et comparaison structurelle. |
| `evals` | ✅ | Datasets de scénarios, scores déterministes et porte CI. |
| `handoff` | ✅ | Passage multi-agent borné, détection de cycle, transfert explicite du budget et lien parent/enfant. |
| `delegation` | ✅ | Échange on-behalf-of, audience, scopes réduits, expiration et protection contre le rejeu. |
| `mcp-client` | ✅ | Serveurs MCP approuvés, transports/outils allowlistés, quotas, épinglage et blocage de dérive. |
| `mcp-server` | ✅ | Exposition de `agent.run`, `inspect`, `list`, `approve`, `cancel` et `replay` comme outils MCP scopés. |

Chaque capacité exige une implémentation explicite et le support de l'adaptateur. Une capacité
incomplète ou inconnue échoue au démarrage avec un code stable et une remédiation (fail-closed).

## Définir un agent

```ts
import {Agent, Tool} from "@raiton/agents"

@Agent({
  name: "support",
  description: "Répond aux demandes de support",
  instructions: "Réponds de façon concise. Consulte la commande avant de confirmer quoi que ce soit.",
  tools: ["lookup_order"],
  budget: {maxSteps: 6, maxToolCalls: 8, maxTokens: 20_000},
})
export class SupportAgent {
  @Tool({
    description: "Retrouve une commande",
    inputSchema: {
      type: "object",
      properties: {orderId: {type: "string"}},
      required: ["orderId"],
      additionalProperties: false,
    },
  })
  async lookup_order(input: {orderId: string}) {
    return {orderId: input.orderId, status: "shipped"}
  }
}
```

## Exécuter

```ts
import {AgentRuntime, createAgentKernel, FakeAgentModel, MemoryAgentsAdapter} from "@raiton/agents"
import {SupportAgent} from "./agents/support.agent.ts"

const kernel = createAgentKernel({mode: "single"}, {
  adapter: new MemoryAgentsAdapter(),
  model: new FakeAgentModel([
    {toolCall: {name: "lookup_order", arguments: {orderId: "A-42"}}},
    {final: "Votre commande A-42 est expédiée."},
  ]),
})
AgentRuntime.use(kernel)

const {agents} = await kernel.defineArtifact({SupportAgent}, "support.agent.ts")
const outcome = await kernel.run(agents[0].name, {goal: "Où est ma commande A-42 ?"})
console.log(outcome.run.status, outcome.result)
```

Dans une application Raiton, montez `AgentsPlugin`. Il configure `AgentRuntime` une seule fois et publie les événements de cycle de vie.

## Intégration modèle

Le runtime dépend du petit contrat `AgentModel`. Pour utiliser `@raiton/ai` :

```ts
import {createAiAgentModel} from "@raiton/agents"

const model = createAiAgentModel({gateway: ai.gateway})
const kernel = createAgentKernel({capabilities: ["definitions", "tools", "planning"]}, {model})
```

L'adaptateur n'importe rien de `@raiton/ai` : la forme de la gateway est structurelle, les versions restent indépendantes.

## Approbation humaine

Un outil `sensitive: true` (ou listé dans `approval.requiredFor`) suspend le run :

```ts
const pending = await kernel.run("support", {goal: "Rembourse la commande A-42"})
if (pending.run.status === "awaiting_approval") {
  await kernel.approve(pending.approval!.id, {decision: "approved", decidedBy: "reviewer"})
}
```

Le refus, l'expiration et l'annulation sont audités. Le run conserve ses étapes et sa trace à chaque point de suspension.
La décision d'approbation est liée au nom, à la version, au hash de schéma, au hash d'arguments et au
tenant ; toute modification l'invalide (`AGENT-4014_APPROVAL_BINDING_MISMATCH`).

## Handoff multi-agent

```ts
const parent = await kernel.run("planner", {goal: "Prépare le dossier"})
const {handoff, child} = await kernel.handoff(parent.run.id, {
  target: "researcher",
  goal: "Vérifie les sources",
  budgetMode: "transfer",
})
```

La profondeur est bornée par `handoff.maxDepth`, les cycles sont refusés, le budget est transféré ou
partagé explicitement et la trace parente contient une étape `handoff` liée au run enfant. Le
propriétaire de l'échec (`parent` ou `child`) est enregistré.

## Délégation on-behalf-of

```ts
const {token, claims} = await kernel.delegate({
  subjectId: "alice",
  scopes: ["tools:read"],
  subjectScopes: ["tools:read", "agents:run"],
  ttlSeconds: 300,
})
const outcome = await kernel.run("researcher", {
  goal: "Lis le dossier",
  principalId: "alice",
  delegationToken: token,
})
```

Le jeton porte un émetteur, une audience, des scopes réduits, une expiration et un `jti` à usage
unique. Seul un hash est persisté. Les scopes effectifs sont l'intersection des scopes du principal,
de l'identité d'agent, de la définition et de la délégation. Un jeton expiré, rejoué ou hors audience
est refusé et audité. En production, injectez une clé de signature stable (`delegationSigningKey`)
depuis `@raiton/vault` ; la clé aléatoire par défaut est locale au processus et réservée aux tests.

## Client et serveur MCP

```ts
const kernel = createAgentKernel(config, {
  mcpTransports: [new MemoryMcpTransport({catalog: {tools, call}})],
})
await kernel.trustMcpServer({name: "catalog", transport: "memory", allowedTools: ["lookup"]})
await kernel.registerMcpTools("catalog")
await kernel.run("researcher", {goal: "Capitale ?"}) // outil : catalog.lookup
```

Un serveur MCP n'est jamais contacté avant l'enregistrement de confiance, l'allowlist de transport,
l'allowlist d'outils et l'épinglage du schéma. Une dérive bloque l'appel
(`AGENT-4029_MCP_SCHEMA_DRIFT`). Quotas, scopes et isolation tenant s'appliquent à chaque invocation.
Les résultats d'outils restent des données non fiables.

Quand `mcp.server.enabled` est vrai, `raiton agent serve` retourne le manifeste et le runtime expose
`agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel` et `agent.replay` comme
outils MCP scopés. Chaque appel réutilise le même handler CQRS et les mêmes gardes que REST et CLI.

## Replay

```ts
const strict = await kernel.replay(runId, {mode: "strict"}) // aucun appel fournisseur ou outil
const live = await kernel.replay(runId, {mode: "live"})     // non-déterminisme documenté
```

Le replay strict restitue les réponses de modèle, les résultats d'outils et les décisions
d'approbation enregistrés, vérifie les versions épinglées et échoue sur toute divergence non
expliquée (`AGENT-5008_REPLAY_MISMATCH`). Le replay live expose son manifeste de non-déterminisme et
ne prétend jamais être identique. Le run d'origine n'est jamais modifié.

## Artifact Bridge

Le Bolt se consomme via l'**Artifact Bridge** Raiton, chemin d'intégration par défaut. Son `package.json` déclare :

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

Le bridge découvre et monte `AgentsPlugin`, `AgentsController`, `AgentOutboxProcessor`, les handlers CQRS, les événements et les resolvers GraphQL. Le code applicatif n'appelle pas `app.register(new AgentsPlugin())` et ne monte aucun contrôleur à la main. Le plugin programmatique reste disponible via `@raiton/agents/plugin` pour les intégrations hors bridge.

## Surfaces

- **REST** : `/agents/health`, `/agents/diagnostics`, `/agents/definitions`, `/agents/runs`, `/agents/run`, `/agents/approvals`, `/agents/replay`, `/agents/eval`, `/agents/handoff`, `/agents/handoffs`, `/agents/delegations`, `/agents/mcp/servers`, `/agents/mcp/discover`, `/agents/mcp/call`, `/agents/kill`, `/agents/revive`, `/agents/audit`, `/agents/retention`, `/agents/dsr`, `/agents/studio`, `/agents/outbox`, `/agents/readiness`.
- **CQRS** : `agent.run`, `agent.approve`, `agent.cancel`, `agent.replay`, `agent.eval`, `agent.inspect`, `agent.trace`, `agent.list`, `agent.runs`, `agent.approvals`, `agent.handoff`, `agent.delegate`, `agent.delegate.revoke`, `agent.mcp.trust`, `agent.mcp.discover`, `agent.mcp.call`, `agent.mcp.servers`, `agent.diagnostics`, `agent.kill`, `agent.revive`, `agent.audit.verify`, `agent.audit.export`, `agent.retention.purge`, `agent.dsr.export`, `agent.readiness`.
- **GraphQL** : requêtes `agents`, `runs`, `inspectRun`, `approvals`, `trace`, `evaluations`, `diagnostics`, `auditTrail`, `retention` ; mutations `runAgent`, `approveAgent`, `cancelRun`, `replayRun`, `evaluateAgent`, `activateKillSwitch`, `releaseKillSwitch`, `dsrExport`.
- **CLI** : `raiton agent init|doctor|diagnostics|capabilities|list|new|run|inspect|eval|replay|handoff|delegate|revoke-delegation|generate|kill|revive|audit|retention|dsr|decide|attest|readiness|studio|outbox|mcp trust|mcp discover|mcp call|mcp list|serve`.
- **Studio** : `kernel.studio()` génère les ressources liste/détail/actions depuis les mêmes contrats (WCAG 2.2 AA, libellés internationalisables).
- **Serveur MCP** : `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel`, `agent.replay`, avec scopes `agents:*` et limitation de débit.

## Architecture

| Chemin | Rôle |
|---|---|
| `source/types.ts` | Capacités, entités, contrat de modèle et contrat d'adaptateur. |
| `source/config.ts` | Défauts, presets, résolution et validation fail-closed. |
| `source/kernel.ts` | `AgentKernel`, services, diagnostic et `AgentRuntime`. |
| `source/registry.ts` | Définitions, versions immuables et publication. |
| `source/tools.ts` | Enregistrement, autorisation, validation et exécution des outils. |
| `source/runner.ts` | Boucle de planification bornée, approbations, budgets, replay strict/live. |
| `source/memory.ts`, `identity.ts`, `approvals.ts` | Mémoire, identité/bac à sable et approbations. |
| `source/handoff.ts`, `delegation.ts` | Handoff multi-agent borné et jetons on-behalf-of. |
| `source/mcp-client.ts`, `mcp-server.ts` | Client MCP de confiance et serveur d'agents scopé. |
| `source/replay.ts` | Plan de replay déterministe depuis les traces enregistrées. |
| `source/traces.ts`, `evals.ts` | Traces masquées, porte d'évaluation, baselines versionnées et rapports stables. |
| `source/observability.ts`, `audit.ts` | Métriques/spans/contexte W3C et preuves d'audit hashées. |
| `source/governance.ts`, `quotas.ts`, `jobs.ts` | Rétention/DSR/legal hold, quotas/backpressure et outbox/DLQ. |
| `source/studio.ts`, `graphql/` | Ressources Studio générées et résolveurs GraphQL partageant le kernel. |
| `source/bounds.ts`, `manifest.ts`, `instance.ts` | Plafonds/troncature prouvée, snapshot de contrats et garde anti-double paquet. |
| `source/decorators.ts` | `@Agent`, `@Tool`, `@Memory` et harvesting. |
| `source/cqrs/`, `controllers/`, `http/` | Un handler par action, partagé par toutes les surfaces. |
| `source/cli/`, `commands/` | Golden path et administration. |
| `source/persistence/` | Entités canoniques, plan SQL et squelette d'adaptateur. |
| `source/adapters/sql.ts` | Adaptateur SQL de référence sur un driver query/execute injecté. |
| `tests/` | Configuration, runtime, sécurité, CLI et exports. |

## Invariants

1. Aucun secret, jeton ou PII brute dans les erreurs, événements, traces ou snapshots.
2. Le tenant et le principal sont résolus côté serveur, jamais depuis le corps de requête.
3. Chaque run a des limites explicites d'étapes, d'outils, de tokens, de coût et de temps.
4. Un outil sensible suspend le run ; aucune approbation implicite.
5. L'exécution d'outil est permissionnée, validée et auditée.
6. Une capacité désactivée ne monte ni route, ni commande, ni outil.
7. Les contrats publics sont versionnés ; toute rupture exige un guide de migration.
8. Toutes les surfaces délèguent au même service ou handler CQRS.
9. Mémoire et traces sont isolées par tenant et principal.
10. Une capacité non implémentée échoue explicitement au lieu de dégrader silencieusement.
11. Un run a un seul writer via un lease CAS ; un lease perdu échoue explicitement.
12. Les traces sont append-only, versionnées et hashées ; une réécriture est détectée.
13. Les sorties d'outils, de mémoire et de MCP sont des données, jamais des instructions système.
14. Les preuves d'audit forment une chaîne SHA-256 ; export et vérification sont disponibles hors ligne.
15. Le legal hold prime toujours sur la rétention ; une purge ou un DSR produit une preuve.
16. Les quotas et `sandbox.maxConcurrency` s'appliquent avant exécution, avec backpressure explicite.
17. La troncature n'est jamais silencieuse : les plafonds sont configurés et hashés dans l'étape.
18. Un double paquet physique ou un adaptateur incomplet échoue explicitement.

## Contexte de confiance (CQRS)

Les surfaces CQRS et CLI ne font jamais confiance à `tenantId`, `principalId`,
`actorId` ou `scopes` fournis dans la charge utile. Sans résolveur de confiance,
ces champs sont rejetés (`AGENT-1009_SCOPE_ESCALATION_BLOCKED`) et, en
multi-tenant, l'opération est refusée. Fournir le contexte authentifié :

```ts
createAgentKernel(config, {
  resolveContext: () => ({
    tenantId: currentTenant(),
    principalId: currentPrincipal(),
    actorId: currentPrincipal(),
    scopes: currentPrincipalScopes(),
  }),
})
```

Les scopes effectifs sont l'intersection du mandat du principal, de l'identité
d'agent et du plafond de la définition. Un champ client n'est jamais additif.

## Durcissement de l'exécution

- `maxSteps` compte les tours de modèle ; les lignes de trace sont plafonnées par
  `traces.maxSteps`.
- Le budget est réservé avant chaque appel payant puis réconcilié.
  `tools.promptInjection` accepte `block` (défaut), `flag` ou `off`.
- Le timeout d'exécution exclut l'attente d'approbation (`activeMs`) ; les
  approbations ont leur propre échéance.
- Une approbation est liée au nom, à la version, au hash de schéma, au hash
  d'arguments et au tenant ; elle est réautorisée à la reprise avec le budget
  d'origine.
- Le kill switch est vérifié avant chaque tour et chaque outil.
- Les traces sont append-only : chaque enregistrement crée une `version` avec
  `previousTraceId` et `contentHash` ; toute altération lève
  `AGENT-5009_TRACE_HASH_MISMATCH`.

## Gouvernance et exploitation

Voir la référence [Exploitation](./docs/operations.fr.md).

- **Observabilité** (`observability.*`) : compteurs, histogrammes et jauges des
  runs, latences, tokens, coûts, appels d'outils, approbations, budgets épuisés
  et kill switches ; le contexte W3C (`traceparent`) est propagé à chaque run.
  Les labels ne contiennent jamais tenant, principal, prompt ou arguments.
  L'échantillonnage est configurable ; l'observabilité désactivée n'alloue
  aucune structure de métrique ou de log.
- **Chaîne d'audit** (`kernel.audit`) : enregistrements append-only liés par
  SHA-256 `previousHash`/`hash` ; `verify()`, `export()` et `verifyExport()`
  détectent toute réécriture (`AGENT-5010_AUDIT_CHAIN_BROKEN`).
- **Rétention, legal hold et DSR** (`kernel.governance`) : matrice par entité et
  classification, purge en cascade prouvée, priorité du legal hold, export,
  anonymisation et suppression d'un principal, hooks `@raiton/vault` et
  `@raiton/compliance`. Chaque purge ou DSR produit une preuve hashée et une
  entrée d'audit.
- **Quotas et backpressure** (`quotas.*`) : débits par tenant, agent et outil,
  plus concurrence globale, par tenant et par agent. `sandbox.maxConcurrency`
  est appliqué ; la saturation lève `AGENT-3008_SANDBOX_LIMIT` avec la dimension
  et `retryAt`, jamais une dégradation silencieuse.
- **Kill switches durables** : persistés dans l'adaptateur, rechargés au
  redémarrage et visibles par toutes les instances ; activation et levée sont
  auditées et exposées en métrique.
- **Plafonds de taille** (`limits.*`) : objectif, entrée, arguments d'outil,
  résultat d'outil, contenu d'étape, contexte mémoire et motif d'approbation.
  Les plafonds durs échouent avec `AGENT-4018_CONTEXT_LIMIT_EXCEEDED` ; la
  troncature d'étape est explicite et conserve `truncated`, `originalLength`,
  `contentHash` et `limitCategory`.
- **Baselines d'évaluation** : dataset versionné (id/version/hash/classification),
  matchers exact/contains/regex/tool, comparaison score/coût/latence,
  `AGENT-7003_EVAL_BASELINE_MISSING` et rapports JSON stables pour la CI.
- **Outbox et jobs** : les événements de cycle de vie passent par une outbox
  idempotente avec déduplication, retries bornés, backoff et dead-letter.
- **Diagnostic** : `/agents/diagnostics` couvre fournisseur de modèle,
  observabilité, quotas, kill switches, legal holds, chaîne d'audit, matrice
  d'opérations de l'adaptateur et détection de double paquet. Aucun secret ni
  PII n'est exposé.
- **Quorum d'approbation** : `approval.quorum` (ou
  `AgentApprovalPolicy.quorum`) maintient une approbation `pending` jusqu'à ce
  que le nombre requis d'approbateurs distincts accepte ; un refus est immédiat
  et un approbateur répété ne compte pas deux fois.
- **Readiness de release** : D1–D15, revue de menace indépendante, validation
  juridique rétention/résidence, propriétaire DSR, quorum et NFR de référence
  sont vérifiés par attestations signées. Voir
  [Readiness de release](./docs/release-readiness.fr.md) ;
  `raiton agent readiness` bloque tant que les signatures externes manquent.
- **Harnais NFR** : `bun run benchmark:nfr` mesure health p95, run p95,
  concurrence, propagation du kill switch, refus de quota et RPO/RTO de reprise ;
  utiliser `--environment reference --output release/nfr.json` pour la
  certification.

## Commandes

```bash
bun test tests          # 103 tests
bun run typecheck       # tsc --noEmit
bun source/bin/index.ts agent capabilities --json
bun source/bin/index.ts agent diagnostics --json
bun source/bin/index.ts agent audit --export --json
bun source/bin/index.ts agent retention --json
bun source/bin/index.ts agent studio --json
bun source/bin/index.ts agent readiness --json
bun source/bin/index.ts agent init --dry-run --json
```

## Frontières

- Les modèles, prompts, embeddings et coûts appartiennent à `@raiton/ai`.
- Le retrieval vectoriel appartient à `@raiton/knowledge`.
- Les sagas durables et tâches humaines longues appartiennent à `@raiton/workflow`.
- Les secrets appartiennent à `@raiton/vault` ; la rétention et les DSR à `@raiton/compliance`.
- L'exécution de code arbitraire et l'automatisation navigateur sont des outils externes explicites et permissionnés.
