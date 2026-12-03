<!--
## Rapport d'impact de synchronisation
- Version : 1.3.0 — intégration des surfaces Raiton `raiton/auth`, CQRS, files, GraphQL, plugins décorés et configuration `orm`
- Principes définis : I. Contrat ORM-agnostique, II. Sécurité fail-closed, III. Multi-tenant optionnel mais étanche, IV. Modularité par capacités, V. Spécification et tests d'abord, VI. Expérience développeur et CLI-first, VII. Vie privée et auditabilité, VIII. Compatibilité et évolution maîtrisée
- Sections ajoutées : aucune
- Sections modifiées : en-tête (nom du paquet `@raiton/auth`), VI (identité du module et CLI), Exigences techniques & contraintes (surfaces d'exécution, autorisation uniforme, configuration ORM)
- Sections supprimées : aucune
- TODO différés : aucun
-->

# Constitution — `@raiton/auth`

## Principes fondamentaux

### I. Contrat ORM-agnostique (NON NÉGOCIABLE)
`@raiton/auth` ne dépend d'aucun ORM à l'exécution. Toute persistance passe par un
contrat d'adaptateur explicite, documenté et versionné. Le paquet cœur ne peut
importer ni Prisma, ni Drizzle, ni TypeORM, ni MikroORM, ni Kysely, ni un client
SQL concret. Un adaptateur de référence peut être fourni séparément, mais il ne
doit jamais être requis pour utiliser les capacités du socle.

Chaque opération de lecture ou d'écriture expose un comportement déterministe
(transaction, idempotence, conflits, pagination) indépendant de l'ORM sous-jacent.
Le développeur doit pouvoir changer d'ORM en remplaçant l'adaptateur, sans modifier
les contrôleurs, les cas d'usage ni la configuration fonctionnelle de son
application.

**Rationale** : le framework Raiton est volontairement libre sur la couche de
données. Imposer un ORM transformerait un paquet d'authentification en dette
d'infrastructure et exclurait la majorité des équipes.

### II. Sécurité fail-closed (NON NÉGOCIABLE)
Tout contrôle d'accès non résolu, toute configuration de secret manquante, tout
adaptateur incomplet et toute erreur de vérification aboutit à un refus explicite.
Aucune valeur par défaut permissive n'est admise pour les secrets, les mots de
passe, les sessions, les clés API, les consentements ou les permissions.

Les secrets (mots de passe, codes PIN, jetons de rafraîchissement, secrets API,
codes de récupération, clés OAuth) sont stockés hachés ou chiffrés selon leur
usage, ne sont jamais journalisés en clair et ne sont restitués qu'une seule fois
lors de leur création lorsque cela est fonctionnellement nécessaire. Les messages
d'erreur d'authentification ne doivent pas permettre d'énumérer les comptes.

**Rationale** : un paquet d'authentification est un composant de confiance. Une
seule valeur par défaut permissive suffit à compromettre toutes les applications
qui l'installent.

### III. Multi-tenant optionnel mais étanche (NON NÉGOCIABLE)
Le mode mono-tenant est le mode par défaut. Le mode multi-tenant est activable
sans réécriture applicative et peut prendre la forme d'un mode « organisations
obligatoires » ou « organisations optionnelles avec espace personnel ». Une fois
activé, aucun utilisateur, aucune préférence, aucun rôle, aucun réglage, aucune
clé et aucun journal ne peut franchir la frontière d'une organisation.

Le tenant effectif est toujours résolu côté serveur. Un identifiant de tenant
fourni par le client est une déclaration, jamais une autorité. Une organisation
inexistante et une organisation étrangère produisent le même refus. Les
opérations de groupe (organisation mère et filles) sont explicites, bornées et
journalisées ; elles ne fusionnent jamais les périmètres.

**Rationale** : la majorité des applications démarrent en mono-tenant, puis
ajoutent des organisations. Le coût d'une fuite inter-tenant est irréversible ;
l'étanchéité doit être structurelle, pas une option de configuration.

### IV. Modularité par capacités (NON NÉGOCIABLE)
Chaque capacité fonctionnelle (identité, sessions, organisations, RBAC,
préférences, réglages, OAuth/OIDC, MFA, OTP, vie privée, audit, administration,
CLI) est déclarée, activable et désactivable indépendamment. Une capacité
désactivée ne monte ni route, ni middleware, ni table, ni commande, ni dépendance
d'exécution.

Toute capacité expose un contrat public stable, ses prérequis, ses événements et
ses points d'extension. Les dépendances entre capacités sont explicites et
vérifiées au démarrage.

**Rationale** : les équipes n'ont pas toutes besoin d'OAuth, de MFA ou du
multi-tenant. Un socle monolithique non modulaire impose une surface d'attaque et
une complexité opérationnelle inutiles.

### V. Spécification et tests d'abord (NON NÉGOCIABLE)
Toute capacité naît d'une spécification validée dans `specs/NNN-<slug>/spec.md`,
avec des stories priorisées et testables indépendamment. Aucune implémentation ne
démarre sans plan, contrat public et tâches dérivés de la spécification.

Le cycle est : test rouge → implémentation → refactor. Les parcours
d'authentification, de session, de tenant, de permission, de consentement et de
suppression de compte sont couverts par des tests unitaires, d'intégration et de
non-régression de sécurité. Un test de fuite inter-tenant est obligatoire pour
toute capacité multi-tenant.

**Rationale** : les régressions d'authentification sont silencieuses et
coûteuses. La spécification et les tests sont le seul filet de sécurité
compatible avec plusieurs ORM et plusieurs runtimes.

### VI. Expérience développeur et CLI-first
Le module `@raiton/auth` doit être installable et opérationnel en moins de quinze
minutes dans une application Raiton neuve. La CLI `raiton-auth` est le point
d'entrée principal : initialisation, ajout de capacités, génération d'adaptateurs,
configuration, diagnostic, migration, amorçage et administration. Le package
expose les mêmes commandes à `bun raiton auth ...` via `main.console.ts` et
`defineCli`, sans patcher le framework ; le binaire autonome reste disponible
pour les environnements sans projet Raiton.

Toute commande est disponible en mode interactif et non interactif, produit une
sortie lisible et une sortie JSON, retourne des codes de sortie stables, est
idempotente et refuse les opérations destructrices sans confirmation explicite.
Les fichiers générés sont marqués, réversibles et ne sont jamais écrasés
silencieusement. Les commandes d'application sont générées dans
`.raiton/cli/commands` et le dossier `.raiton/cli` doit être versionné.

**Rationale** : un paquet d'authentification se juge d'abord à son intégration.
Une CLI médiocre multiplie les erreurs de configuration et les incidents de
production.

### VII. Vie privée et auditabilité par conception
Toute action sensible (connexion, échec, changement de mot de passe, attribution
de rôle, changement de tenant, création ou révocation de clé, consentement,
export, suppression) émet un événement d'audit horodaté, attribuable à un acteur
et à un tenant. Les journaux ne contiennent jamais de secret ni de donnée
personnelle non nécessaire.

Les consentements sont versionnés, prouvables, révocables lorsqu'ils sont
optionnels, et les finalités obligatoires sont déclarées. L'export et la
suppression de données suivent un cycle de vie traçable, avec délai de grâce,
politique de rétention et preuve d'exécution.

**Rationale** : l'authentification manipule les données les plus sensibles de
l'application. L'audit et la conformité ne peuvent pas être ajoutés après coup.

### VIII. Compatibilité et évolution maîtrisée
Le paquet suit le versionnage sémantique. Une rupture de contrat d'adaptateur,
de configuration, de schéma d'événement ou de route publique est majeure et
accompagnée d'un guide de migration et d'un codemod lorsque c'est possible.

Les migrations de données sont additives par défaut, réversibles lorsque la
plateforme le permet, et jamais exécutées automatiquement en production sans
plan explicite. Les versions de Raiton, de runtime et d'adaptateur supportées
sont déclarées et vérifiées au démarrage.

**Rationale** : un paquet installé dans plusieurs applications doit pouvoir
évoluer sans provoquer de ruptures silencieuses chez ses consommateurs.

## Exigences techniques & contraintes

- **Framework cible** : Raiton `6.15.0-beta.34` ou version ultérieure compatible,
  API publique du framework (injection, contrôleurs, middlewares, gardes, plugins
  décorés, contrats schema-first, événements, CQRS, files de jobs, GraphQL, scheduler,
  cache, sécurité HTTP/HTTPS, observabilité, health-check, manifeste, bridge, CLI,
  configuration `orm`). Le paquet est utilisable avec Bun, Node.js et Deno dans les
  limites documentées du framework.
- **Réutilisation** : les primitives Raiton disponibles ne sont pas réimplémentées
  (pas de second bus d'événements, de second bus de commandes/requêtes, de second
  système de files, de second serveur GraphQL, routeur, cache, validateur ou
  harvester). Toute exception est encapsulée derrière un contrat testable et documentée
  dans les specs.
- **Authentification** : la décision d'authentification de requête, les stratégies,
  le principal (`@CurrentUser`), les challenges `401`, les sessions cookie et les
  schémas OpenAPI sont fournis par Raiton (spec framework
  `006-passport-authentication`, façade `raiton/auth`). `@raiton/auth` fournit les
  vérificateurs, l'identité, les sessions durables, le tenant, les permissions et la
  conformité, sans créer de second moteur, de second format `401`/`403` ni de second
  bus d'événements. Les tests de requête utilisent `createAuthHarness`.
- **Exécution** : les cas d'usage impératifs passent par `raiton/cqrs` (un handler par
  commande ou requête), les effets asynchrones par `raiton/queues` (jobs idempotents,
  retry, DLQ), et GraphQL reste une surface optionnelle déléguée aux mêmes handlers et
  gardes. REST, GraphQL et CLI ne dupliquent jamais la logique métier.
- **CLI** : commandes exposées via `RaitonCommand`/`RaitonCommands` et
  `main.console.ts`/`defineCli` ; la façade `auth` étend la commande native `auth` au
  lieu de la dupliquer ; `.raiton/cli` versionné ; binaire autonome optionnel.
- **Persistance** : contrat d'adaptateur obligatoire ; aucun ORM imposé. La
  configuration `orm` de `raiton.config.*` et `RaitonConfig.getOrm()` fournissent le
  choix partagé par la CLI, la génération, le diagnostic et le health-check. Un
  adaptateur de référence peut être publié dans un paquet distinct.
- **Identifiants** : UUID par défaut, générés par le paquet ou l'adaptateur ;
  aucune dépendance à une séquence propriétaire d'un ORM.
- **Temps** : dates UTC, stockées et restituées en ISO 8601 ; les comparaisons
  d'expiration tolèrent une dérive d'horloge configurable.
- **Configuration** : fichier `raiton-auth.config.*` versionné, variables
  d'environnement pour les secrets, validation au démarrage, aucune valeur
  secrète par défaut.
- **Interface** : messages d'erreur en français par défaut, catalogue de codes
  d'erreur stable, réponses HTTP cohérentes, OpenAPI générable.
- **Internationalisation** : libellés et messages externalisables ; le français
  est la langue de référence, l'anglais est pris en charge par le catalogue.
- **Observabilité** : événements structurés, métriques de connexion, de refus et
  de latence, hooks d'intégration vers les systèmes de l'application.
- **Conformité** : RGPD par défaut pour les capacités de vie privée ; les
  exigences locales doivent pouvoir être ajoutées par politique.
- **Tests** : tests unitaires, d'intégration avec un adaptateur de test en
  mémoire, tests de contrat pour chaque adaptateur publié, tests de sécurité
  multi-tenant et tests de non-régression CLI.
- **Documentation** : guide de démarrage, référence de configuration, référence
  des contrats, guide de migration, guide de sécurité et exemples par capacité.

## Workflow de développement

1. **Spécification** (`$speckit-specify`) — stories priorisées, exigences
   testables, entités, critères de succès. Validation du périmètre.
2. **Clarification** (`$speckit-clarify`) — résolution des ambiguïtés de
   périmètre, de sécurité ou d'expérience avant planification.
3. **Plan** (`$speckit-plan`) — architecture, contrats d'adaptateur, modèle de
   données, contrats HTTP et CLI, stratégie de tests.
4. **Tâches** (`$speckit-tasks`) — tâches ordonnées, parallélisables identifiées,
   rattachées aux stories.
5. **Implémentation** (`$speckit-implement`) — TDD, aucun dépassement de
   périmètre, aucune dépendance ORM dans le cœur.
6. **Analyse** (`$speckit-analyze`) — cohérence spec/plan/tâches et conformité à
   la constitution avant fusion.

**Portes de qualité** : (a) tests verts ; (b) aucun secret en clair dans le code,
les journaux ou les fixtures ; (c) aucun import ORM dans le paquet cœur ;
(d) test de fuite inter-tenant pour toute capacité multi-tenant ; (e) contrat
d'adaptateur documenté et testé ; (f) migration et guide de mise à jour pour
toute rupture ; (g) messages d'erreur en français et codes stables.

## Gouvernance

La constitution prime sur toute autre pratique documentée. Les amendements
exigent un rapport d'impact, une revue par le mainteneur du paquet et un
versionnage sémantique : MAJEUR pour la suppression ou la redéfinition
incompatible d'un principe, MINEUR pour un principe ajouté ou étendu, PATCH pour
une clarification. Toute revue vérifie la conformité aux principes ; la
complexité non justifiée est refusée.

Le guide d'exécution au quotidien est le plan de la fonctionnalité courante
(`specs/NNN-<slug>/plan.md`). En cas de conflit entre une pratique locale et la
constitution, la constitution l'emporte jusqu'à amendement documenté.

**Version** : 1.2.0 | **Ratifiée le** : 2026-11-30 | **Dernière modification** : 2026-12-01
