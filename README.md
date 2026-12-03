# @raiton/agents — Runtime d'agents

> Agents déployables, outils MCP, mémoire, planification, identité, approbations et traces rejouables.

**Famille** : IA & Agents  
**Vague** : Vague 1 — Agent-native  
**Priorité** : P0  
**Statut** : spécification (aucun code d'implémentation dans ce dépôt)  
**Framework cible** : Raiton `6.20.0-beta.41`

## Rôle

`@raiton/agents` transforme les briques Raiton (MCP, artifacts, DI, CQRS, events, queues, debug) en runtime d'agents. Un agent est un artifact `*.agent.ts` versionné, déployable, observable, rejouable et gouverné : il découvre des outils, planifie, utilise une mémoire, délègue, demande une approbation humaine et expose ses propres outils MCP. Le module ne remplace ni la gateway `@raiton/ai`, ni le RAG `@raiton/knowledge`, ni les workflows `@raiton/workflow`.

## Capacités

| Capacité | Description | Dépend de |
|---|---|---|
| `definitions` | Artifacts `*.agent.ts`, décorateurs `@Agent`, `@Tool`, `@Memory` et versions immuables. | — |
| `tools` | Découverte automatique depuis `@McpTool`, contrôleurs, services, OpenAPI et serveurs MCP externes. | definitions |
| `memory` | Mémoire de conversation, mémoire longue durée et mémoire vectorielle via `@raiton/knowledge`. | tools |
| `planning` | Stratégies ReAct, plan-exécute, routeur et superviseur avec limites explicites. | tools |
| `handoff` | Délégation entre agents, spécialisation, contrat de passage et retour de résultat. | planning |
| `identity` | Principal d'agent, scopes, budget, propriétaire et audit des actions. | definitions |
| `delegation` | On-behalf-of, échange de jeton, consentement et limites d'usage. | identity |
| `human-in-the-loop` | Approbations via files, événements et Studio, avec expiration et décision traçable. | planning |
| `mcp-client` | Consommation de serveurs MCP externes avec scopes, quotas et audit. | tools |
| `mcp-server` | Exposition des agents comme outils MCP avec schémas et permissions. | definitions |
| `sandbox` | Permissions d'outils, limites d'exécution, budgets de tokens et arrêt d'urgence. | identity |
| `traces` | Timeline, tokens, coût, outils, décisions et replay via le debug Raiton. | planning |
| `evals` | Jeux de tests, scénarios, scores et non-régression des trajectoires. | traces |

## Surfaces

- **REST** : routes générées depuis les contrats schema-first.
- **GraphQL** : surface optionnelle déléguée aux mêmes handlers et gardes.
- **MCP** : `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`, `agent.cancel`, `agent.replay`.
- **CLI** : `raiton agent new`, `raiton agent run`, `raiton agent inspect`, `raiton agent eval`, `raiton agent serve`.
- **Studio** : ressources d'administration générées depuis les contrats.

## Dépendances

- **`@raiton/ai`** : modèles, prompts, embeddings, coûts et sorties structurées.
- **`@raiton/knowledge`** : mémoire vectorielle et retrieval optionnels.
- **`@raiton/auth`** : principal, scopes, organisations et consentement.
- **`@raiton/vault`** : secrets d'outils, identité et signatures de traces.
- **`@raiton/compliance`** : rétention des traces, DSR et preuves d'audit.
- **`@raiton/workflow`** : approbations durables et sagas complexes lorsque le besoin dépasse le runtime.
- **`@raiton/studio`** : console d'agents, inspection et replay.

## Spécifications

| Code | Spécification | Priorité | Statut |
|---|---|---|---|
| 001 | [Socle @raiton/agents](./specs/001-agents-foundation/spec.md) | P0 | Brouillon |
| 001-Q | [Checklist de qualité](./specs/001-agents-foundation/checklists/requirements.md) | — | Validée |

## Standard « Raiton Module 2026 »

- [x] Capacités activables et configuration validée.
- [x] Contrat d'adaptateur + in-memory + génération ORM.
- [x] Contrats schema-first → REST, OpenAPI, client, MCP, structured outputs.
- [x] CQRS, événements, files, outbox et idempotence.
- [x] CLI, diagnostic, migrations et ressources Studio.
- [x] Hooks vault, compliance et IA.
- [x] Documentation FR/EN, tests et snapshots de contrats.

## Démarrer avec SpecKit

> Le scaffold `.specify/` et les skills `.agents/skills/` sont mutualisés depuis `raiton-auth`. Copier ces dossiers dans le module (ou exécuter SpecKit depuis le dépôt du module) avant de lancer les commandes.

```bash
# Depuis le dossier du module
$speckit-clarify specs/001-agents-foundation/spec.md
$speckit-plan specs/001-agents-foundation/spec.md
$speckit-tasks specs/001-agents-foundation/spec.md
```
