# Journal des modifications

Toutes les évolutions notables de `@raiton/agents` sont documentées ici.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le
versionnage suit [SemVer](https://semver.org/lang/fr/). La version du contrat
public (`CONTRACT_VERSION`) est suivie séparément de la version du paquet.

## 0.4.2 — 2026-12-23

### Ajouté

- Décoration des artefacts montables (contrôleurs, handlers CQRS, résolveurs GraphQL, serveurs MCP, planificateurs et processeurs de file) avec `@Hookable()` afin de permettre leur observation via `@HookFor`, avec le test `tests/hookable.test.ts`.

### Modifié

- Cible Raiton relevée vers `6.23.2-beta.51` (`>=6.23.2-beta.51 <7.0.0`) dans le manifeste, la configuration et la documentation.
- Documentation bilingue alignée sur l’anglais par défaut (README et guides synchronisés).

## [0.4.1] - 2026-12-21

### Modifié

- Cible Raiton relevée vers `6.22.0-beta.48` (`>=6.22.0-beta.48 <7.0.0`) dans le manifeste, la configuration et la documentation.

## [0.4.0] - 2026-12-04

Gouvernance et exploitation : observabilité, audit infalsifiable, rétention/DSR,
quotas, kill switch durable, Studio, GraphQL, plafonds de taille, baselines,
outbox, matrice d'adaptateur, snapshots de contrats et diagnostic élargi.

### Ajouts

- **Observabilité** : métriques, histogrammes, jauges, spans W3C
  (`traceparent`), échantillonnage, alertes et logs filtrés par liste blanche.
- **Audit** : chaîne SHA-256 append-only, `verify()`, `export()` et
  `verifyExport()`; toute réécriture lève `AGENT-5010_AUDIT_CHAIN_BROKEN`.
- **Gouvernance** : matrice classification/rétention, purge en cascade prouvée,
  legal hold prioritaire, export/anonymisation/suppression DSR, hooks
  `vault`/`compliance`.
- **Quotas et backpressure** : débits tenant/agent/outil, concurrence globale,
  tenant et agent, `reject` ou `queue`, erreur `AGENT-3008_SANDBOX_LIMIT`.
- **Kill switch durable** : persistance, rechargement, partage entre instances,
  preuve d'activation/levée.
- **Surfaces** : ressources Studio générées, résolveurs GraphQL, commandes CLI
  `diagnostics`, `kill`, `revive`, `audit`, `retention`, `dsr`, `studio`,
  `outbox`, routes REST et actions CQRS associées.
- **Plafonds** : `limits.*`, erreur `AGENT-4018_CONTEXT_LIMIT_EXCEEDED`,
  troncature explicite hashée (`truncated`, `originalLength`, `contentHash`,
  `limitCategory`), budget de tokens mémoire.
- **Évaluation** : datasets versionnés/classifiés, matchers exact/contains/regex/
  tool/absentTool, baselines, comparaison score/coût/latence, rapport JSON stable.
- **Outbox** : journal idempotent des événements, déduplication, retries,
  backoff, dead-letter et replay.
- **Contrats** : matrice d'opérations d'adaptateur, snapshots versionnés vérifiés
  en CI, détection de double paquet et montage idempotent.
- **Diagnostic** : fournisseur de modèle, observabilité, quotas, kill switches,
  legal holds, audit, matrice d'adaptateur et copies physiques.
- **Quorum d'approbation** : `approval.quorum` / `AgentApprovalPolicy.quorum`,
  décisions multiples, refus immédiat, idempotence par approbateur.
- **Readiness de release** : attestations signées HMAC-SHA256, registre D1–D15,
  `agent decide`, `agent attest`, `agent readiness`, porte REST/CQRS/GraphQL.
- **NFR** : harnais `benchmark:nfr` (latence, concurrence, propagation kill
  switch, quota, RPO/RTO) et cibles vérifiées.
- **Sécurité/conformité** : `docs/threat-model.md` et
  `docs/release-readiness.md` bilingues comme entrées de revue externe.
- **Documentation** : `docs/operations.md` et `docs/operations.fr.md`,
  README/llms/AGENTS alignés.

## [0.3.0] - 2026-12-04

Multi-agent et MCP : handoff borné, délégation on-behalf-of, client et serveur
MCP, replay strict/live exhaustif et adaptateur SQL de référence.

### Sécurité et exécution (P0)

- **Contexte serveur uniquement** : les surfaces CQRS rejettent `tenantId`,
  `principalId`, `actorId` et `scopes` fournis par le client
  (`AGENT-1009_SCOPE_ESCALATION_BLOCKED`) ; un résolveur de contexte authentifié
  remplace ces champs. Les scopes effectifs sont l'intersection du mandat, de
  l'identité et du plafond de la définition.
- **Autorisation objet** : toute lecture, annulation, approbation ou replay par
  identifiant filtre le tenant ; une ressource étrangère produit le même refus
  qu'une ressource inexistante. En multi-tenant, un tenant absent est un refus.
- **Approbations** : liaison à la version et au hash d'outil, au hash de schéma,
  au hash d'arguments et au tenant ; réautorisation à la reprise ; budget
  d'origine réappliqué ; auto-approbation refusée ; décision identique
  idempotente, décision opposée en conflit.
- **Exécution** : lease et CAS (`revision`) sur chaque écriture de run, budget
  réservé avant l'action payante, `maxSteps` = tours de modèle, plafond de trace
  séparé, timeout actif hors attente d'approbation, kill switch vérifié avant
  chaque tour et chaque outil, annulation coopérative et idempotente.
- **Traces append-only** : chaque enregistrement crée une révision liée à la
  précédente avec hash de contenu ; une réécriture est détectée
  (`AGENT-5009_TRACE_HASH_MISMATCH`).
- **Sorties non fiables** : guardrail d'injection de prompt (`block` par défaut,
  `flag` ou `off`), sorties d'outils et de mémoire jamais concaténées aux
  instructions système.
- **Tests** : `tests/security.test.ts` couvre escalade, isolation multi-tenant,
  IDOR, TOCTOU, auto-approbation, idempotence, bail perdu, budget, timeout,
  annulation, kill switch, traces append-only et injection.
  `tests/extensions.test.ts` couvre les capacités v0.2/v0.3 : handoff (lien
  parent/enfant, profondeur, cycle, allowlist, budget), délégation on-behalf-of
  (scopes, audience, expiration, révocation, rejeu), client MCP (registre de
  confiance, allowlist, quotas, scopes, dérive de schéma, sorties), serveur MCP
  (manifeste, scopes, rate limit, élévation client) et replay strict sans appel
  externe. L'adaptateur SQL de référence est testé sur SQLite via un driver
  `query/execute` injecté. La suite compte 73 tests.

### Ajouté

- **Handoff** : contrat de passage, profondeur maximale, détection de cycle,
  transfert ou partage explicite du budget, propriétaire de l'échec et lien
  parent/enfant dans la trace. Erreurs `AGENT-4021`, `AGENT-4022`.
- **Délégation** : jetons on-behalf-of signés, audience, scopes réduits,
  expiration, usage unique et intersection des scopes au run. Seul un hash du
  jeton est persisté. Erreurs `AGENT-4023` à `AGENT-4026`.
- **Client MCP** : registre de confiance, transports allowlistés, allowlist
  d'outils, quotas, épinglage de schéma et blocage de dérive. Erreurs
  `AGENT-4027` à `AGENT-4031`.
- **Serveur MCP** : `agent.run`, `agent.inspect`, `agent.list`, `agent.approve`,
  `agent.cancel` et `agent.replay` exposés comme outils MCP scopés, avec
  validation entrée/sortie, rate limit et audit.
- **Replay** : mode strict reconstruit depuis la trace (réponses modèle,
  résultats d'outils et décisions d'approbation) et mode live avec manifeste de
  non-déterminisme. Divergence stricte bloquante (`AGENT-5008`).
- **Persistance** : `SqlAgentsAdapter` de référence sur un driver
  query/execute injecté ; nouvelles entités `AgentHandoff`, `DelegationToken`,
  `McpServer` et `McpTool`.
- **Surfaces** : commandes CQRS, routes REST, CLI `replay`, `handoff`,
  `delegate`, `revoke-delegation`, `mcp trust|discover|call|list` et manifeste
  `serve`.
- **Contrat** : `CONTRACT_VERSION` passe à `2.0.0` ; les adaptateurs
  personnalisés doivent ajouter `handoffs`, `delegations`, `mcpServers` et
  `mcpTools`.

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
- **Documentation et exemples** : `README.md`, `README.fr.md`, `llms.txt`,
  `AGENTS.md`, catalogue d'erreurs et exemples.
- **Tests** : 34 tests de configuration, registre, runner, outils, mémoire,
  traces, évaluations, décorateurs, CLI et exports.

### Limites connues

- `handoff`, `delegation`, `mcp-client` et `mcp-server` sont spécifiés mais pas
  encore implémentés ; les activer échoue explicitement.
- Les ressources Studio et le serveur MCP seront livrés avec leurs modules.

[Unreleased]: https://github.com/protorians/raiton-agents/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/protorians/raiton-agents/releases/tag/v0.4.0
[0.3.0]: https://github.com/protorians/raiton-agents/releases/tag/v0.3.0
[0.1.0]: https://github.com/protorians/raiton-agents/releases/tag/v0.1.0
