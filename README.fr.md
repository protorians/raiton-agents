# `@raiton/agents` — runtime d'agents

> Agents déployables, outils, mémoire, planification, identité, approbations, traces et évaluations pour Raiton.

[English](./README.md) | **Français**

**Famille** : IA & Agents  
**Vague** : Vague 1 — Agent-native  
**Priorité** : P0  
**Statut** : socle implémenté (`0.1.0`) — définitions, outils, mémoire, planification, identité, approbations humaines, bac à sable, traces et évaluations  
**Framework cible** : Raiton `6.20.0-beta.41` (`>=6.20.0-beta.41 <7.0.0`)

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

| Capacité | Statut en `0.1.0` | Description |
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
| `handoff` | 🚧 | Contrat de passage entre agents. |
| `delegation` | 🚧 | On-behalf-of, consentement et scopes délégués. |
| `mcp-client` | 🚧 | Consommation de serveurs MCP externes. |
| `mcp-server` | 🚧 | Exposition des agents comme outils MCP scopés. |

Activer une capacité non encore implémentée échoue au démarrage avec `AGENT-1004_CAPABILITY_NOT_IMPLEMENTED` (fail-closed).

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

## Surfaces

- **REST** : `/agents/health`, `/agents/definitions`, `/agents/runs`, `/agents/run`, `/agents/approvals`, `/agents/replay`, `/agents/eval`.
- **CQRS** : `agent.run`, `agent.approve`, `agent.cancel`, `agent.replay`, `agent.eval`, `agent.inspect`, `agent.trace`, `agent.list`, `agent.runs`, `agent.approvals`.
- **CLI** : `raiton agent init|doctor|capabilities|list|new|run|inspect|eval|generate|serve`.
- **Studio** : ressources générées depuis les contrats (avec le module Studio).
- **MCP** : `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel`, `agent.replay` (avec `mcp-server`).

## Architecture

| Chemin | Rôle |
|---|---|
| `source/types.ts` | Capacités, entités, contrat de modèle et contrat d'adaptateur. |
| `source/config.ts` | Défauts, presets, résolution et validation fail-closed. |
| `source/kernel.ts` | `AgentKernel`, services, diagnostic et `AgentRuntime`. |
| `source/registry.ts` | Définitions, versions immuables et publication. |
| `source/tools.ts` | Enregistrement, autorisation, validation et exécution des outils. |
| `source/runner.ts` | Boucle de planification bornée, approbations, budgets, replay. |
| `source/memory.ts`, `identity.ts`, `approvals.ts` | Mémoire, identité/bac à sable et approbations. |
| `source/traces.ts`, `evals.ts` | Traces masquées et porte d'évaluation. |
| `source/decorators.ts` | `@Agent`, `@Tool`, `@Memory` et harvesting. |
| `source/cqrs/`, `controllers/`, `http/` | Un handler par action, partagé par toutes les surfaces. |
| `source/cli/`, `commands/` | Golden path et administration. |
| `source/persistence/` | Entités canoniques, plan SQL et squelette d'adaptateur. |
| `tests/` | Configuration, runtime, sécurité, CLI et exports. |
| `specs/001-agents-foundation/` | Spécification SpecKit et checklist de qualité. |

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

## Commandes

```bash
bun test tests          # 34 tests
bun run typecheck       # tsc --noEmit
bun source/bin/index.ts agent capabilities --json
bun source/bin/index.ts agent init --dry-run --json
```

## Spécifications

```bash
$speckit-clarify specs/001-agents-foundation/spec.md
$speckit-plan specs/001-agents-foundation/spec.md
$speckit-tasks specs/001-agents-foundation/spec.md
```

## Frontières

- Les modèles, prompts, embeddings et coûts appartiennent à `@raiton/ai`.
- Le retrieval vectoriel appartient à `@raiton/knowledge`.
- Les sagas durables et tâches humaines longues appartiennent à `@raiton/workflow`.
- Les secrets appartiennent à `@raiton/vault` ; la rétention et les DSR à `@raiton/compliance`.
- L'exécution de code arbitraire et l'automatisation navigateur sont des outils externes explicites et permissionnés.
