# Journal des modifications

Toutes les évolutions notables de `@raiton/agents` sont documentées ici.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le
versionnage suit [SemVer](https://semver.org/lang/fr/). La version du contrat
public (`CONTRACT_VERSION`) est suivie séparément de la version du paquet.

## [Unreleased]

## [0.1.0] - 2026-12-03

Premier socle public : runtime d'agents agent-native avec artifacts décorés,
boucle de planification bornée, outils permissionnés, mémoire isolée,
approbations humaines, traces masquées et évaluations déterministes.

### Ajouté

- **Socle** : `AgentKernel`, configuration validée fail-closed, presets
  `local`/`team`/`regulated`, adaptateur mémoire, plugin Raiton, diagnostic,
  migrations et `AgentRuntime`.
- **Définitions** : artifacts `*.agent.ts`, décorateurs `@Agent`, `@Tool`,
  `@Memory`, harvesting, versions immuables, publication et retrait.
- **Outils** : registre, schémas JSON stricts, scopes, liste de refus,
  validation, timeout, permissions et appels audités.
- **Mémoire** : mémoire de conversation et long terme, upsert par clé,
  isolation tenant/principal, rétention et limite de volume.
- **Planification** : boucle ReAct bornée (pensée, outil, observation,
  décision, réponse finale) avec limites d'étapes, d'outils, de tokens, de coût
  et de temps ; erreurs explicites et arrêt avant coût non autorisé.
- **Identité et bac à sable** : principal, propriétaire, scopes, budget,
  statut, expiration, kill switch par tenant/agent et concurrence maximale.
- **Approbations humaines** : suspension, demande, expiration, décision,
  reprise et audit ; refus et annulation explicites.
- **Traces et replay** : timeline, masquage des secrets, comparaison
  structurelle, replay avec versions d'agent et différences.
- **Évaluations** : datasets JSON, scores déterministes, rapport, porte CI.
- **Surfaces** : CQRS (`agent.run`, `agent.approve`, `agent.cancel`,
  `agent.replay`, `agent.eval`, `agent.inspect`, `agent.trace`, `agent.list`,
  `agent.runs`, `agent.approvals`), REST, contrôleur et CLI
  (`init`, `doctor`, `capabilities`, `list`, `new`, `run`, `inspect`, `eval`,
  `generate`, `serve`).
- **Persistance** : modèle canonique, plan SQL pour PostgreSQL/MySQL/SQLite et
  squelette d'adaptateur ORM-agnostique.
- **Intégration IA** : adaptateur structurel `createAiAgentModel` pour
  `@raiton/ai`, sans import de SDK fournisseur.
- **Documentation et exemples** : `README.md`, `README.fr.md`,
  `README.en.md`, `llms.txt`, `AGENTS.md`, catalogue d'erreurs et exemples.
- **Tests** : 34 tests de configuration, registre, runner, outils, mémoire,
  traces, évaluations, décorateurs, CLI et exports.

### Limites connues

- `handoff`, `delegation`, `mcp-client` et `mcp-server` sont spécifiés mais pas
  encore implémentés ; les activer échoue explicitement.
- Les ressources Studio et le serveur MCP seront livrés avec leurs modules.

[Unreleased]: https://github.com/protorians/raiton-agents/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/protorians/raiton-agents/releases/tag/v0.1.0
