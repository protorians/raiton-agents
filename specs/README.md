# @raiton/agents — Programme de spécifications

**Statut** : Brouillon v1 — 2026-12-03  
**Paquet** : `@raiton/agents`  
**Famille** : IA & Agents  
**Vague** : Vague 1 — Agent-native  
**Priorité** : P0

## Vision

`@raiton/agents` transforme les briques Raiton (MCP, artifacts, DI, CQRS, events, queues, debug) en runtime d'agents. Un agent est un artifact `*.agent.ts` versionné, déployable, observable, rejouable et gouverné : il découvre des outils, planifie, utilise une mémoire, délègue, demande une approbation humaine et expose ses propres outils MCP. Le module ne remplace ni la gateway `@raiton/ai`, ni le RAG `@raiton/knowledge`, ni les workflows `@raiton/workflow`.

## Ce que le module n'est pas

- Une gateway LLM : les modèles, le routage et les coûts sont fournis par `@raiton/ai`.
- Un serveur MCP concurrent : il consomme et expose MCP via les primitives Raiton.
- Un moteur de workflow métier : les sagas, compensations et tâches humaines durables appartiennent à `@raiton/workflow`.
- Un bac à sable de code arbitraire ou un navigateur : les outils d'exécution sont explicites, permissionnés et externes.
- Un agent autonome sans limite : tout agent a une identité, un budget, des scopes et un arrêt d'urgence.

## Capacités et spécifications

| Capacité | Ce qu'elle apporte | Dépend de | Statut |
|---|---|---|---|
| `definitions` | Artifacts `*.agent.ts`, décorateurs `@Agent`, `@Tool`, `@Memory` et versions immuables. | — | Incluse dans 001 |
| `tools` | Découverte automatique depuis `@McpTool`, contrôleurs, services, OpenAPI et serveurs MCP externes. | definitions | Incluse dans 001 |
| `memory` | Mémoire de conversation, mémoire longue durée et mémoire vectorielle via `@raiton/knowledge`. | tools | Incluse dans 001 |
| `planning` | Stratégies ReAct, plan-exécute, routeur et superviseur avec limites explicites. | tools | Incluse dans 001 |
| `handoff` | Délégation entre agents, spécialisation, contrat de passage et retour de résultat. | planning | Incluse dans 001 |
| `identity` | Principal d'agent, scopes, budget, propriétaire et audit des actions. | definitions | Incluse dans 001 |
| `delegation` | On-behalf-of, échange de jeton, consentement et limites d'usage. | identity | Incluse dans 001 |
| `human-in-the-loop` | Approbations via files, événements et Studio, avec expiration et décision traçable. | planning | Incluse dans 001 |
| `mcp-client` | Consommation de serveurs MCP externes avec scopes, quotas et audit. | tools | Incluse dans 001 |
| `mcp-server` | Exposition des agents comme outils MCP avec schémas et permissions. | definitions | Incluse dans 001 |
| `sandbox` | Permissions d'outils, limites d'exécution, budgets de tokens et arrêt d'urgence. | identity | Incluse dans 001 |
| `traces` | Timeline, tokens, coût, outils, décisions et replay via le debug Raiton. | planning | Incluse dans 001 |
| `evals` | Jeux de tests, scénarios, scores et non-régression des trajectoires. | traces | Incluse dans 001 |

## Séquencement interne

1. **001 — Socle** : installation, configuration, contrats, adaptateur, plugin, événements, diagnostic, CLI minimale.
2. **Capacités P1** : activables indépendamment dès que le socle est stable.
3. **Capacités P2/P3** : opérations avancées, hooks écosystème, optimisation et administration.
4. **Durcissement** : tests de sécurité, snapshots de contrats, documentation FR/EN et guides de migration.

## Specs

| Code | Spec | Priorité | Statut |
|---|---|---|---|
| 001 | [Socle @raiton/agents](./001-agents-foundation/spec.md) | P0 | Brouillon |
| 001-Q | [Checklist de qualité](./001-agents-foundation/checklists/requirements.md) | — | Validée |

> Les specs par capacité seront découpées après validation du socle et de la clarification du périmètre. Le présent document sert de contrat de programme : aucune capacité listée ne doit être implémentée hors d'une spec validée.

## Dépendances écosystème

- **`@raiton/ai`** : modèles, prompts, embeddings, coûts et sorties structurées.
- **`@raiton/knowledge`** : mémoire vectorielle et retrieval optionnels.
- **`@raiton/auth`** : principal, scopes, organisations et consentement.
- **`@raiton/vault`** : secrets d'outils, identité et signatures de traces.
- **`@raiton/compliance`** : rétention des traces, DSR et preuves d'audit.
- **`@raiton/workflow`** : approbations durables et sagas complexes lorsque le besoin dépasse le runtime.
- **`@raiton/studio`** : console d'agents, inspection et replay.
