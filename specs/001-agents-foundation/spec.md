# Spécification de la fonctionnalité : Socle @raiton/agents — Runtime d'agents

**Branche de fonctionnalité** : `001-agents-foundation`

**Créée le** : 2026-12-03

**Statut** : Brouillon

**Paquet** : `@raiton/agents`

**Famille** : IA & Agents

**Vague** : Vague 1 — Agent-native

**Priorité** : P0

**Aligné sur Raiton** : `6.20.0-beta.41` — API publique du framework (contrats schema-first, CQRS, files de jobs, événements, outbox, cache, scheduler, GraphQL, MCP, debug, observabilité, plugins décorés, CLI et configuration `orm`).

**Entrée** : Description du besoin : « Créer un runtime d'agents agent-native pour Raiton : définitions en artifacts, découverte d'outils MCP, mémoire, planification, handoff, identité, délégation, human-in-the-loop, sandbox, traces et évaluations. »

## Périmètre et capacités

`@raiton/agents` transforme les briques Raiton (MCP, artifacts, DI, CQRS, events, queues, debug) en runtime d'agents. Un agent est un artifact `*.agent.ts` versionné, déployable, observable, rejouable et gouverné : il découvre des outils, planifie, utilise une mémoire, délègue, demande une approbation humaine et expose ses propres outils MCP. Le module ne remplace ni la gateway `@raiton/ai`, ni le RAG `@raiton/knowledge`, ni les workflows `@raiton/workflow`.

| Capacité | Ce qu'elle apporte | Dépend de | Surfaces |
|---|---|---|---|
| `definitions` | Artifacts `*.agent.ts`, décorateurs `@Agent`, `@Tool`, `@Memory` et versions immuables. | — | CLI, artifacts, REST |
| `tools` | Découverte automatique depuis `@McpTool`, contrôleurs, services, OpenAPI et serveurs MCP externes. | definitions | MCP, REST |
| `memory` | Mémoire de conversation, mémoire longue durée et mémoire vectorielle via `@raiton/knowledge`. | tools | REST, MCP |
| `planning` | Stratégies ReAct, plan-exécute, routeur et superviseur avec limites explicites. | tools | REST, MCP |
| `handoff` | Délégation entre agents, spécialisation, contrat de passage et retour de résultat. | planning | REST, MCP |
| `identity` | Principal d'agent, scopes, budget, propriétaire et audit des actions. | definitions | REST, MCP |
| `delegation` | On-behalf-of, échange de jeton, consentement et limites d'usage. | identity | REST, MCP |
| `human-in-the-loop` | Approbations via files, événements et Studio, avec expiration et décision traçable. | planning | REST, MCP, Studio |
| `mcp-client` | Consommation de serveurs MCP externes avec scopes, quotas et audit. | tools | MCP |
| `mcp-server` | Exposition des agents comme outils MCP avec schémas et permissions. | definitions | MCP |
| `sandbox` | Permissions d'outils, limites d'exécution, budgets de tokens et arrêt d'urgence. | identity | REST, MCP |
| `traces` | Timeline, tokens, coût, outils, décisions et replay via le debug Raiton. | planning | REST, Studio |
| `evals` | Jeux de tests, scénarios, scores et non-régression des trajectoires. | traces | REST, CLI |

### Ce que le module n'est pas

- Une gateway LLM : les modèles, le routage et les coûts sont fournis par `@raiton/ai`.
- Un serveur MCP concurrent : il consomme et expose MCP via les primitives Raiton.
- Un moteur de workflow métier : les sagas, compensations et tâches humaines durables appartiennent à `@raiton/workflow`.
- Un bac à sable de code arbitraire ou un navigateur : les outils d'exécution sont explicites, permissionnés et externes.
- Un agent autonome sans limite : tout agent a une identité, un budget, des scopes et un arrêt d'urgence.

---

## Scénarios utilisateur & tests *(obligatoire)*

### Story utilisateur 1 - Installer et activer le module (Priorité : P1)

En tant que développeur d'une application Raiton, je veux installer `@raiton/agents`, activer uniquement les capacités utiles et obtenir un diagnostic actionnable, afin de livrer un premier parcours en moins de quinze minutes sans câbler manuellement les briques du framework.

**Pourquoi cette priorité** : c'est la promesse minimale du module. Sans installation réussie, configuration valide et adaptateur fonctionnel, aucune autre capacité n'est démontrable.

**Test indépendant** : dans une application Raiton vide, exécuter l'initialisation avec un sous-ensemble de capacités, démarrer l'application, appeler le health-check et provoquer une erreur de configuration pour vérifier le refus fail-closed.

**Scénarios d'acceptation** :

1. **Étant donné** une application Raiton sans module installé, **Quand** le développeur exécute l'initialisation et choisit les capacités et l'adaptateur de test, **Alors** une configuration versionnable, un enregistrement de plugin, un adaptateur en mémoire, un plan de migration et un manifeste sont produits, et l'application démarre sans erreur.
2. **Étant donné** une capacité désactivée, **Quand** l'application démarre, **Alors** aucune route, table, commande, ressource Studio ou outil MCP de cette capacité n'est monté.
3. **Étant donné** un secret absent, une valeur inconnue ou une dépendance manquante, **Quand** l'application démarre ou que le diagnostic s'exécute, **Alors** le démarrage échoue avec un message actionnable plutôt que de fonctionner en mode permissif.
4. **Étant donné** une installation saine, **Quand** le diagnostic s'exécute, **Alors** il retourne un succès, la liste des capacités actives, la version de l'adaptateur et les migrations en attente.

---

### Story utilisateur 2 - Définir un agent comme artifact déployable (Priorité : P1)

En tant que développeur, je veux déclarer un agent dans un fichier `*.agent.ts` avec ses instructions, ses outils, sa mémoire et ses limites, afin qu'il soit versionné, testé, déployé et découvert par le runtime comme n'importe quel autre artifact Raiton.

**Pourquoi cette priorité** : C'est la différence entre un script isolé et une plateforme : un agent doit avoir un contrat, une version, un propriétaire et un cycle de vie.

**Test indépendant** : Créer un agent minimal avec un outil, le charger par le harvester, l'exécuter via CLI et vérifier la version, les permissions et l'inventaire produit.

**Scénarios d'acceptation** :

1. **Étant donné** un fichier `*.agent.ts` déclaré avec `@Agent`, **Quand** l'application démarre, **Alors** l'agent est découvert une seule fois, versionné et listé dans le manifeste.
2. **Étant donné** un agent qui déclare un outil inexistant ou non autorisé, **Quand** il est chargé, **Alors** le démarrage ou le diagnostic échoue en nommant l'outil et le scope manquant.
3. **Étant donné** deux versions d'un agent, **Quand** une exécution est lancée, **Alors** la version effective est traçable et reproductible.
4. **Étant donné** un agent sans budget ni limite d'exécution, **Quand** il est chargé, **Alors** les valeurs par défaut sûres s'appliquent ou le chargement est refusé.

---

### Story utilisateur 3 - Exécuter un agent avec outils, mémoire et approbations (Priorité : P1)

En tant qu'utilisateur ou opérateur, je veux lancer un agent qui planifie, appelle des outils, consulte sa mémoire et demande une approbation avant une action sensible, afin d'obtenir un résultat fiable sans perdre le contrôle.

**Pourquoi cette priorité** : La valeur du runtime se prouve sur une trajectoire complète : plan, outils, mémoire, décision humaine et résultat. Chaque maillon manquant transforme l'agent en démo.

**Test indépendant** : Lancer un agent avec un outil de lecture et un outil d'écriture protégé, vérifier la planification, l'appel, la demande d'approbation, la reprise après approbation et l'audit.

**Scénarios d'acceptation** :

1. **Étant donné** un agent avec un objectif et des outils autorisés, **Quand** il s'exécute, **Alors** chaque étape (pensée, outil, observation, décision) est tracée avec tokens, coût et latence.
2. **Étant donné** un outil marqué sensible, **Quand** l'agent veut l'appeler, **Alors** une demande d'approbation est créée et l'exécution est suspendue sans perdre son état.
3. **Étant donné** une approbation accordée ou refusée, **Quand** l'exécution reprend, **Alors** la décision est appliquée, auditée et la trajectoire reste rejouable.
4. **Étant donné** un budget de tokens ou de coût atteint, **Quand** l'agent continue, **Alors** il s'arrête avec un résultat explicite et un état consultable.
5. **Étant donné** un outil qui renvoie une injection de prompt, **Quand** l'agent l'utilise, **Alors** le guardrail configuré bloque ou isole la sortie et l'incident est audité.

---

### Story utilisateur 4 - Rejouer et évaluer une trajectoire (Priorité : P2)

En tant qu'ingénieur, je veux rejouer une exécution avec les mêmes entrées et les mêmes versions d'outils, comparer deux trajectoires et mesurer une non-régression, afin de corriger un agent sans deviner.

**Pourquoi cette priorité** : Un agent non rejouable est impossible à déboguer et impossible à certifier. Le replay et les évaluations sont la condition de la production.

**Test indépendant** : Exécuter un scénario, rejouer la trace, modifier la version d'un outil ou du prompt, comparer les scores et vérifier le blocage de la porte d'évaluation.

**Scénarios d'acceptation** :

1. **Étant donné** une exécution terminée, **Quand** elle est rejouée, **Alors** les entrées, versions de prompt, versions d'outils et décisions sont restituées et les différences sont expliquées.
2. **Étant donné** un jeu de scénarios d'évaluation, **Quand** il s'exécute sur deux versions d'agent, **Alors** les scores, coûts et taux de réussite sont comparés.
3. **Étant donné** une régression au-delà du seuil, **Quand** la porte CI s'exécute, **Alors** le déploiement est bloqué avec les scénarios fautifs.
4. **Étant donné** une trace sensible, **Quand** elle est consultée, **Alors** les secrets et PII sont masqués selon la politique de rétention.

---

### Story utilisateur 5 - Exposer le module sur REST, GraphQL, MCP et CLI sans dupliquer la logique (Priorité : P1)

En tant que développeur ou agent, je veux consommer les mêmes actions par HTTP, GraphQL, MCP et CLI, afin d'automatiser le module sans créer de surfaces divergentes ni de règles métier dupliquées.

**Pourquoi cette priorité** : l'écosystème Raiton est agent-native. Un module qui n'expose pas ses actions de façon uniforme ne peut pas être opéré par un agent, un back-office ou un client typé sans réimplémentation.

**Test indépendant** : exécuter une action via REST, la rejouer via le bus CQRS, l'appeler via un outil MCP et via la CLI, puis comparer les résultats, les erreurs et les audits.

**Scénarios d'acceptation** :

1. **Étant donné** une action déclarée avec un handler CQRS unique, **Quand** elle est appelée par REST, GraphQL, MCP ou CLI, **Alors** le même handler s'exécute et retourne le même résultat ou le même code d'erreur catalogue.
2. **Étant donné** les contrats schema-first du module, **Quand** l'application démarre, **Alors** la validation runtime, les types, OpenAPI, le client typé, le manifeste et les sorties structurées d'IA sont générés depuis la même source.
3. **Étant donné** un outil MCP du module, **Quand** un agent l'appelle sans le scope requis, **Alors** l'appel est refusé, audité et limité en débit, sans contourner l'autorisation HTTP.
4. **Étant donné** une commande CLI, **Quand** elle est exécutée en mode JSON, **Alors** elle produit une sortie stable, un code de sortie documenté et aucune donnée secrète.
5. **Étant donné** une action GraphQL activée, **Quand** un champ sensible est demandé, **Alors** les mêmes gardes, filtres de tenant et politiques de masquage que REST s'appliquent.

---

### Story utilisateur 6 - Gouverner, observer et intégrer le module (Priorité : P2)

En tant qu'opérateur ou responsable conformité, je veux auditer les actions, suivre les coûts et les erreurs, et brancher les hooks cryptographiques, de conformité et d'IA, afin d'exploiter le module en production sans le modifier.

**Pourquoi cette priorité** : un module générique devient un composant de confiance seulement s'il est observable, gouverné et intégré aux autres briques de l'écosystème.

**Test indépendant** : enregistrer un écouteur d'événement, provoquer une action sensible, vérifier l'audit, les métriques et l'absence de secret ; activer un hook vault ou conformité et vérifier son effet.

**Scénarios d'acceptation** :

1. **Étant donné** un écouteur d'événement enregistré, **Quand** une action du module se produit, **Alors** l'écouteur reçoit un événement horodaté, typé, attribuable à un acteur et à un tenant, sans secret.
2. **Étant donné** une action sensible, **Quand** elle est exécutée, **Alors** une preuve d'audit est produite avec l'acteur, le tenant, la ressource, la décision et le corrélateur de requête.
3. **Étant donné** `@raiton/vault` actif, **Quand** un champ classifié sensible est écrit, **Alors** il est chiffré ou signé selon la politique, et la recherche sur données chiffrées utilise un index aveugle déclaré.
4. **Étant donné** `@raiton/compliance` actif, **Quand** une politique de rétention ou une demande DSR s'applique, **Alors** le module expose les hooks nécessaires et produit une preuve d'exécution.
5. **Étant donné** `@raiton/agents` ou `@raiton/ai` actif, **Quand** un agent découvre le module, **Alors** les outils autorisés, les scopes et les embeddings pertinents sont exposés sans coupler le cœur à un fournisseur LLM.
6. **Étant donné** une panne d'un consommateur ou d'un fournisseur, **Quand** l'événement ou le job est retraité, **Alors** la politique de retry, DLQ, idempotence et outbox de Raiton s'applique sans perte silencieuse.

---

### Story utilisateur 7 - Diagnostiquer et faire évoluer l'installation (Priorité : P3)

En tant qu'opérateur, je veux vérifier la santé du module, comprendre une erreur de configuration et suivre les migrations, afin de détecter les problèmes avant la production et de faire évoluer l'installation sans rupture silencieuse.

**Pourquoi cette priorité** : un module mal configuré peut échouer silencieusement ou exposer une surface inattendue. Le diagnostic et la migration maîtrisée réduisent le temps de résolution et le risque de régression.

**Test indépendant** : provoquer chaque erreur courante (secret absent, adaptateur incomplet, fournisseur indisponible, migration en attente, quota dépassé) et vérifier que le diagnostic la détecte avec une remédiation.

**Scénarios d'acceptation** :

1. **Étant donné** une installation saine, **Quand** le diagnostic s'exécute, **Alors** il retourne un succès, un résumé des capacités actives et l'état des dépendances.
2. **Étant donné** une erreur de configuration ou un adaptateur incomplet, **Quand** le diagnostic s'exécute, **Alors** il échoue, nomme l'élément fautif et propose une commande de correction.
3. **Étant donné** une migration en attente, **Quand** le diagnostic s'exécute, **Alors** il signale le plan sans l'appliquer automatiquement en production.
4. **Étant donné** une version majeure du module, **Quand** l'application démarre avec un contrat incompatible, **Alors** le refus est explicite et le guide de migration est référencé.

---

### Cas limites

- L'agent boucle entre deux outils : le runtime détecte la répétition, applique la limite d'étapes et retourne un échec explicite.
- Un serveur MCP externe tombe pendant une exécution : l'étape est marquée en échec, la politique de retry s'applique et l'état reste reprenable.
- Une approbation humaine expire : l'exécution est annulée ou escaladée selon la politique, avec une preuve d'expiration.
- Un agent tente d'accéder à la mémoire d'un autre tenant : le retrieval est filtré par principal et tenant, et la tentative est auditée.
- Le budget est épuisé au milieu d'un outil : l'outil est interrompu si possible, l'état est persisté et aucun coût supplémentaire n'est engagé.
- Une délégation on-behalf-of expire : l'agent délégué perd ses scopes et l'action échoue en refus explicite.
- Configuration présente mais invalide (capacité inconnue, dépendance circulaire, valeur hors bornes) : refus au démarrage avec la liste des erreurs.
- Adaptateur partiellement implémenté : refus avant la première requête, avec les opérations manquantes nommées.
- Deux copies physiques du paquet ou du framework dans le graphe de dépendances : détection et message explicite, car les conteneurs et les hooks ne seraient pas partagés.
- Capacité désactivée après avoir produit des données : les données restent intactes, les routes disparaissent, aucune suppression implicite.
- Événement publié alors qu'aucun écouteur n'existe : succès silencieux, aucun échec.
- Redémarrage à chaud : les hooks, routes, consommateurs et outils MCP ne sont pas dupliqués.
- Tenant absent, inconnu ou étranger : même refus, sans révéler l'existence de la ressource.
- Fournisseur externe indisponible ou lent : erreur explicite, reprise selon la politique de retry, aucun succès simulé.
- Quota ou budget dépassé : refus explicite avec la dimension atteinte, sans dégradation silencieuse du service.
- Migration en attente ou schéma divergent : diagnostic bloquant, aucune migration appliquée automatiquement en production.

---

## Exigences *(obligatoire)*

### Exigences fonctionnelles

- **FR-001** : Le module DOIT fournir un format d'artifact `*.agent.ts` versionné, découvrable par le harvester Raiton, avec instructions, outils, mémoire, planning, budget et politique d'approbation.
- **FR-002** : Le module DOIT découvrir les outils depuis `@McpTool`, les contrôleurs, les services, OpenAPI et les serveurs MCP externes, avec schémas, scopes et politique d'audit.
- **FR-003** : Le module DOIT fournir une mémoire de conversation et une mémoire longue durée, avec isolation par principal et tenant et délégation optionnelle à `@raiton/knowledge`.
- **FR-004** : Le module DOIT supporter les stratégies de planification ReAct, plan-exécute, routeur et superviseur, avec limites d'étapes, de tokens, de coût et de temps.
- **FR-005** : Le module DOIT fournir un handoff entre agents avec contrat de passage, résultat, erreurs et trace de délégation.
- **FR-006** : Le module DOIT fournir une identité d'agent (principal, propriétaire, scopes, budget) et une délégation on-behalf-of avec consentement et expiration.
- **FR-007** : Le module DOIT suspendre et reprendre une exécution pour approbation humaine via files, événements et Studio, avec décision auditée.
- **FR-008** : Le module DOIT fournir un sandbox de permissions et un arrêt d'urgence par agent, tenant ou organisation.
- **FR-009** : Le module DOIT tracer chaque étape (pensée, outil, observation, décision) et permettre le replay avec les versions d'entrées et d'outils.
- **FR-010** : Le module DOIT fournir des évaluations de trajectoires avec scénarios, scores, coûts et portes de non-régression.
- **FR-011** : Le module DOIT exposer les agents comme outils MCP et consommer des serveurs MCP externes sans contourner les scopes ni l'audit.
- **FR-012** : Le module NE DOIT PAS embarquer de fournisseur LLM : il consomme `@raiton/ai` et reste testable avec un modèle fake déterministe.
- **FR-013** : Le module DOIT déclarer chaque capacité avec son identifiant, ses dépendances, ses routes, ses commandes, ses outils MCP, ses événements et son état d'activation.
- **FR-014** : Toute capacité DOIT être activable et désactivable sans réécriture applicative ; une capacité désactivée ne DOIT monter ni route, ni table, ni commande, ni outil MCP, ni consommateur.
- **FR-015** : La configuration DOIT être validée au démarrage ; une valeur inconnue, une dépendance manquante, un secret absent ou un adaptateur incomplet DOIT produire un refus explicite et actionnable.
- **FR-016** : Les entrées, sorties, événements et erreurs publiques DOIVENT être déclarés avec les contrats schema-first de Raiton (`t`, `@Input`, `@Output`, `defineEvent`) afin d'alimenter validation, types, OpenAPI, client, manifeste et sorties structurées d'IA.
- **FR-017** : La persistance DOIT passer par un contrat d'adaptateur ORM-agnostique, documenté et versionné ; le cœur du module NE DOIT PAS importer d'ORM ni de client de base de données.
- **FR-018** : Un adaptateur de test en mémoire et une horloge injectable DOIVENT être fournis pour les tests, les démonstrations et les évaluations d'agents sans dépendance externe.
- **FR-019** : Chaque action DOIT être exposée par une commande ou une requête CQRS unique ; REST, GraphQL, MCP, CLI et Studio DOIVENT déléguer au même handler et aux mêmes gardes, sans dupliquer la logique métier.
- **FR-020** : Les effets asynchrones DOIVENT utiliser les files de jobs Raiton avec identifiant de déduplication, politique de retry, DLQ et, lorsque l'écriture métier l'exige, outbox transactionnelle idempotente.
- **FR-021** : Le module DOIT publier des événements de cycle de vie typés, horodatés en UTC, attribuables à un acteur et à un tenant, sans secret ni donnée personnelle non nécessaire.
- **FR-022** : Les routes REST et, lorsqu'elles sont activées, les champs GraphQL DOIVENT être protégés par les gardes Raiton et par les scopes du module ; tout accès non résolu DOIT échouer en refus explicite (fail-closed).
- **FR-023** : Les outils MCP DOIVENT déclarer leurs scopes, leur schéma d'entrée et de sortie, leur politique d'audit et de limitation de débit ; un outil ne DOIT jamais exposer un secret ni contourner l'autorisation de la surface HTTP.
- **FR-024** : La CLI DOIT exposer les commandes du module via `RaitonCommand`/`RaitonCommands`, `main.console.ts` et `defineCli`, avec sortie lisible, sortie JSON, codes de sortie stables et confirmation des opérations destructrices.
- **FR-025** : Le module DOIT fournir un health-check et un diagnostic couvrant la configuration, les dépendances, l'adaptateur, les migrations en attente, les fournisseurs critiques et les quotas.
- **FR-026** : Le module DOIT exposer des ressources Studio générées depuis ses contrats (liste, détail, actions, inspection) sans créer une seconde UI admin ni une seconde source de vérité.
- **FR-027** : Les données sensibles DOIVENT pouvoir être chiffrées, signées, masquées ou détruites via les hooks de `@raiton/vault`, et les politiques de classification, rétention, DSR et preuve via les hooks de `@raiton/compliance`.
- **FR-028** : Le module DOIT exposer aux agents les outils et embeddings pertinents via `@raiton/agents`, `@raiton/ai` et `@raiton/knowledge` lorsque ces modules sont actifs, sans coupler le cœur à un fournisseur LLM.
- **FR-029** : Les métriques, traces, logs et coûts DOIVENT respecter le mode d'observabilité Raiton et ne rien coûter lorsqu'il est désactivé ; les journaux NE DOIVENT JAMAIS contenir de secret, de jeton ou de donnée personnelle en clair.
- **FR-030** : Toute erreur publique DOIT porter un code stable, un message en français par défaut, un statut HTTP cohérent, un catalogue versionné et une documentation actionnable.
- **FR-031** : Le module DOIT fournir des tests unitaires, d'intégration, de contrat, de sécurité multi-tenant, de non-régression CLI et des snapshots de contrats, ainsi qu'un mode test déterministe.
- **FR-032** : Le module DOIT documenter son installation, sa configuration, ses contrats, ses migrations, sa sécurité et ses exemples en français et en anglais, avec des extraits `llms.txt` et `AGENTS.md`.
- **FR-033** : Toute rupture de contrat d'adaptateur, de configuration, de schéma d'événement ou de route publique DOIT être majeure, accompagnée d'un guide de migration et, lorsque possible, d'un codemod.

### Entités clés *(à inclure si la fonctionnalité implique des données)*

- **AgentDefinition** : Agent nommé, instructions, modèle, outils, mémoire, planning, budget et politique d'approbation.
- **AgentVersion** : Version immuable d'une définition, statut, date d'activation et résultats d'évaluation.
- **AgentRun** : Exécution d'un agent, objectif, entrée, état, résultat, coût, durée et statut.
- **AgentStep** : Étape d'une trajectoire : pensée, appel d'outil, observation, décision ou handoff.
- **ToolInvocation** : Appel d'outil, paramètres, résultat, erreur, durée, scope et décision d'autorisation.
- **MemoryRecord** : Souvenir de conversation ou de long terme, portée, source, fraîcheur et politique de rétention.
- **ApprovalRequest** : Demande d'approbation humaine, action concernée, échéance, décideur et décision.
- **AgentIdentity** : Principal d'agent, propriétaire, scopes, budget, tenant et statut.
- **AgentTrace** : Trace complète et rejouable d'une exécution, avec versions et masquage des données sensibles.
- **AgentEvalRun** : Évaluation d'un agent sur un jeu de scénarios, scores, coûts et comparaison de versions.

---

## Critères de succès *(obligatoire)*

### Résultats mesurables

- **SC-001** : Un développeur peut créer, exécuter et inspecter un agent outillé en moins de quinze minutes dans une application Raiton neuve.
- **SC-002** : 100 % des appels d'outils et des décisions d'approbation produisent une trace auditable, attribuable à un agent, un acteur et un tenant.
- **SC-003** : Une exécution peut être rejouée avec les mêmes versions et produit une trajectoire comparable, hors appels externes non déterministes explicitement marqués.
- **SC-004** : Un dépassement de budget ou de limite d'étapes arrête l'agent avant tout coût supplémentaire non autorisé.
- **SC-005** : Une régression de trajectoire sur un jeu de référence bloque la porte d'évaluation avant déploiement.
- **SC-006** : Aucune mémoire ou trace d'un tenant n'est accessible depuis un autre tenant lors des tests de fuite.
- **SC-007** : Un développeur nouveau sur Raiton peut installer le module, activer une capacité et exécuter un parcours de bout en bout en moins de quinze minutes, sans modifier le framework.
- **SC-008** : 100 % des actions sensibles produisent une preuve d'audit exploitable et aucun secret n'apparaît dans les journaux, les erreurs ou les snapshots de contrat.
- **SC-009** : Les mêmes scénarios d'acceptation passent sur l'adaptateur en mémoire et sur au moins deux adaptateurs de référence, sans divergence de comportement.

---

## Hypothèses

- Les agents sont déclarés comme artifacts Raiton et chargés par le harvester ou le bridge, sans second runtime parallèle.
- Les outils sensibles sont explicitement marqués et nécessitent une approbation ou un scope renforcé.
- Les modèles et embeddings sont fournis par `@raiton/ai` ; un modèle fake déterministe est disponible pour les tests.
- Les approbations humaines de première version passent par les files et événements Raiton, avec une surface Studio optionnelle.
- L'application hôte fournit un runtime Raiton compatible, un conteneur d'injection, un routeur, un bus CQRS, un bus d'événements, un système de files, un cache, un scheduler et un logger ; le module les consomme sans les réimplémenter.
- Le mode mono-tenant est le mode par défaut ; le multi-tenant est activable et, une fois actif, le tenant effectif est toujours résolu côté serveur.
- Les fournisseurs externes (LLM, KMS, email, stockage, paiement, etc.) sont optionnels, remplaçables et testables via des adaptateurs en mémoire ou des fakes.
- Le français est la langue de référence des messages et de la documentation ; l'anglais est fourni par le catalogue et les extraits `llms.txt`/`AGENTS.md`.
- Les performances cibles sont celles d'une application Raiton de production standard ; les chiffres des critères de succès sont des objectifs de première version, mesurés sur un environnement de référence documenté.

---

## Dépendances et intégration

- **`@raiton/ai`** : modèles, prompts, embeddings, coûts et sorties structurées.
- **`@raiton/knowledge`** : mémoire vectorielle et retrieval optionnels.
- **`@raiton/auth`** : principal, scopes, organisations et consentement.
- **`@raiton/vault`** : secrets d'outils, identité et signatures de traces.
- **`@raiton/compliance`** : rétention des traces, DSR et preuves d'audit.
- **`@raiton/workflow`** : approbations durables et sagas complexes lorsque le besoin dépasse le runtime.
- **`@raiton/studio`** : console d'agents, inspection et replay.

### Briques Raiton réutilisées

- MCP pour la découverte et l'exposition d'outils.
- DI et artifacts pour les définitions et le harvester.
- CQRS pour les commandes `run`, `approve`, `cancel`, `replay` et les requêtes d'inspection.
- Events et queues pour les approbations, les exécutions longues et les évaluations.
- Debug Raiton pour les traces, le replay et l'explication.
- Observabilité pour les tokens, coûts, latences et erreurs par agent.

### Hooks écosystème

- **Vault** : Les credentials d'outils et les secrets d'agents sont référencés via `@raiton/vault` ; les traces peuvent être signées pour prouver leur intégrité.
- **Compliance** : Les traces et mémoires sont classifiées, soumises à rétention, exportables et supprimables ; les décisions d'approbation constituent des preuves.
- **IA & agents** : Le module est le runtime qui consomme `@raiton/ai` et expose les agents comme outils MCP aux autres agents.
- **Studio** : ressources générées depuis les contrats et les handlers, sans UI admin parallèle.

---

## Surface MCP et CLI

### Outils MCP

| Outil | Rôle | Scope requis |
|---|---|---|
| `agent.run` | Lancer un agent avec un objectif et des paramètres validés. | `agents:run` |
| `agent.inspect` | Lire l'état, la trace et les étapes d'une exécution. | `agents:read` |
| `agent.list` | Lister les agents, versions et capacités disponibles. | `agents:read` |
| `agent.approve` | Accorder ou refuser une approbation humaine. | `agents:approve` |
| `agent.cancel` | Arrêter une exécution et libérer ses ressources. | `agents:control` |
| `agent.replay` | Rejouer une exécution avec les versions enregistrées. | `agents:replay` |

### Commandes CLI

| Commande | Rôle |
|---|---|
| `raiton agent new` | Générer un artifact `*.agent.ts` avec outils, mémoire et limites. |
| `raiton agent run` | Exécuter un agent en mode interactif ou JSON. |
| `raiton agent inspect` | Afficher une trace, ses étapes, coûts et décisions. |
| `raiton agent eval` | Exécuter un jeu de scénarios et produire un rapport. |
| `raiton agent serve` | Exposer les agents comme outils MCP. |

---

## Conformité au standard « Raiton Module 2026 »

- [x] Capacités activables, section `raiton.config.*` et valeurs par défaut sûres.
- [x] Contrat d'adaptateur, adaptateur in-memory et génération ORM.
- [x] Contrats TypeBox/schema-first → validation, types, OpenAPI, client, structured outputs IA.
- [x] REST, GraphQL optionnel, MCP tools/prompts/resources avec scopes et audit.
- [x] CQRS (une commande/requête par action), événements, files et outbox.
- [x] CLI `raiton agents ...` avec init, doctor, generate et commandes métier.
- [x] Ressources Studio générées depuis les contrats.
- [x] Hooks crypto, conformité et IA documentés.
- [x] Documentation FR/EN, `llms.txt`, `AGENTS.md`, tests et snapshots de contrats.
