# Exploitation — @raiton/agents

[English](./operations.md) | **Français**

Ce guide couvre les garanties d'exploitation du contrat `2.0.0` :
observabilité, audit, rétention/DSR, quotas, kill switches durables, plafonds de
taille, baselines d'évaluation, outbox et diagnostic.

## Observabilité

Configuration :

```json
{
  "observability": {
    "enabled": true,
    "sampleRate": 0.2,
    "logFields": ["event", "code", "runId", "agentName", "tool", "traceId"],
    "maxLabelCardinality": 200,
    "alerts": {"failureRate": 0.25, "cost": 100, "expiredApprovals": 10, "activeKillSwitches": 1}
  }
}
```

- Chaque run reçoit un `traceparent` W3C ; un contexte entrant se transmet via
  `kernel.run(agent, {goal, traceparent})`. Le run conserve `w3cTraceId`,
  `spanId`, `traceparent` et `traceSampled`.
- `kernel.observability.snapshot()` retourne compteurs, histogrammes et jauges.
  Les métriques ne contiennent jamais tenant, principal, prompt, identifiant de
  run ou arguments bruts.
- `kernel.observability.alerts({...})` évalue le taux d'échec, le coût, les
  approbations expirées et les kill switches actifs. `kernel.alerts()` calcule
  les mêmes valeurs depuis les métriques, approbations et kill switches
  courants ; les alertes actives apparaissent dans le diagnostic.
- Quand `enabled` est faux, aucune structure de métrique, span ou log n'est
  allouée et le comportement fonctionnel reste identique.

Métriques minimales : `agent.runs.started`, `agent.runs.completed`,
`agent.runs.failed`, `agent.run.duration_ms`, `agent.tool.duration_ms`,
`agent.tool.failed`, `agent.budget.exhausted`, `agent.approvals.pending`,
`agent.kill_switch.active`, `agent.truncation.total`.

## Chaîne d'audit

`kernel.audit` enregistre les actions sensibles (`run.started`,
`run.completed`, `run.failed`, `approval.requested`, `approval.decided`,
`kill-switch.activated`, `kill-switch.released`, `quota.refused`,
`retention.purged`, `dsr.*`, `legal-hold.*`).

```ts
await kernel.audit.append({action: "manual.review", subjectType: "run", subjectId: runId})
const verification = await kernel.audit.verify()       // {valid, records, head, brokenAt}
const exported = await kernel.audit.export()           // JSON vérifiable
kernel.audit.verifyExport(exported)                    // vérification hors ligne
```

Chaque enregistrement porte une `sequence` contiguë, `payloadHash`,
`previousHash` et `hash` (SHA-256). Toute réécriture ou suppression rompt la
chaîne et lève `AGENT-5010_AUDIT_CHAIN_BROKEN`. La rétention d'audit est
distincte (365 jours par défaut) et doit être alignée sur la politique de
conformité.

## Rétention, legal hold et DSR

La matrice de rétention vit dans `governance.retentionDays` et est exposée par
`kernel.governance.retentionMatrix()` avec une classification par entité
(`public`, `internal`, `confidential`, `personal`, `secret`).

```json
{
  "governance": {
    "enabled": true,
    "retentionDays": {"runs": 30, "steps": 30, "traces": 30, "memories": 30, "audits": 365},
    "legalHold": true,
    "dsrOwner": "@raiton/compliance",
    "residency": "eu-west",
    "residencyByTenant": {"acme": "eu-west", "us-client": "us-east"},
    "anonymizePrefix": "anon",
    "hooks": {"vault": true, "compliance": true}
  }
}
```

- `governance.purge(now?)` supprime les enregistrements expirés parmi runs,
  steps, traces, invocations, mémoires, approbations, replays, évaluations,
  handoffs et délégations. Il retourne `removed`, `held`, `byEntity` et un
  `proofHash`.
- Le legal hold prime toujours : `placeLegalHold({scope, tenantId, principalId,
  reason})` bloque la purge et incrémente `held`.
- `exportSubject` rassemble tous les enregistrements d'un principal (runs et
  enfants, mémoires, délégations) et masque les secrets.
- `anonymizeSubject` remplace les identifiants et contenus en conservant les
  références d'audit. `deleteSubject` supprime en cascade et produit une preuve ;
  il est refusé sous legal hold.
- Les hooks vault/compliance s'injectent via `createAgentKernel(config,
  {governanceHooks: {vault, compliance}})`. Le module porte les hooks, pas la
  politique juridique.

## Quotas et backpressure

```json
{
  "quotas": {
    "enabled": true,
    "tenantPerMinute": 600,
    "agentPerMinute": 300,
    "toolPerMinute": 1200,
    "maxConcurrentPerTenant": 100,
    "maxConcurrentPerAgent": 20,
    "backpressure": "reject",
    "queueTimeoutMs": 1000
  },
  "sandbox": {"maxConcurrency": 4}
}
```

Les quotas s'appliquent avant le run et avant chaque appel d'outil.
`sandbox.maxConcurrency` est le plafond global. Un refus lève
`AGENT-3008_SANDBOX_LIMIT` avec `{dimension, limit, retryAt}` ; `backpressure:
"queue"` attend jusqu'à `queueTimeoutMs` avant de refuser. La saturation est
visible dans `kernel.quotas.snapshot()` et le diagnostic.

## Kill switches durables

```ts
kernel.sandbox.kill("tenant:acme", "incident SEC-42", {tenantId: "acme", activatedBy: "oncall"})
kernel.sandbox.kill("assistant", "incident")
kernel.sandbox.kill("*", "arrêt global")
await kernel.sandbox.listActive()
kernel.sandbox.revive("assistant", {actorId: "oncall"})
```

Les switches sont persistés dans l'adaptateur (`killSwitches`), rechargés au
premier contrôle après redémarrage et partagés entre instances utilisant le même
adaptateur. Chaque activation/levée est auditée et exposée en jauge. Une cible
arrêtée fait échouer le run avec `AGENT-3008_SANDBOX_LIMIT`
(`dimension: kill-switch`).

## Plafonds de taille et troncature

Les défauts `limits.*` suivent NFR-005 : objectif 32 Kio, entrée 256 Kio,
arguments d'outil 1 Mio, résultat d'outil 1 Mio, contenu d'étape 8 Kio, contexte
mémoire 16 Kio et motif d'approbation 4 Kio.

- Objectif/entrée au-delà du plafond dur : `AGENT-4018_CONTEXT_LIMIT_EXCEEDED`.
- Arguments d'outil au-delà du plafond : même erreur, avant exécution.
- Résultat d'outil, contenu d'étape et contexte mémoire sont tronqués
  explicitement. L'étape conserve `truncated`, `originalLength`, `contentHash`
  et `limitCategory` ; le marqueur contient le hash et la taille d'origine.
- `agent.truncation.total` compte les troncatures par catégorie.

## Baselines d'évaluation

Un dataset accepte `{id, version, classification, scenarios}`. Un scénario peut
utiliser `expected` (contains) ou `expectation` avec `exact`, `contains`,
`regex`, `tool` ou `absentTool` ; un scénario critique se marque
`critical: true`.

```ts
const run = await kernel.evaluate("assistant", dataset, {
  gate: true,
  publishBaseline: true,
  requireBaseline: false,
})
kernel.evals.exportReport(run)   // JSON stable pour la CI
```

Une baseline absente lève `AGENT-7003_EVAL_BASELINE_MISSING` quand
`evals.requireBaseline` est vrai. Une régression au-delà de
`evals.regressionTolerance` ou sous `evals.threshold` bloque la porte avec les
scénarios fautifs.

## Quorum d'approbation

`approval.quorum` (défaut 1) ou `AgentApprovalPolicy.quorum` exige des
approbateurs distincts. Une approbation reste `pending` jusqu'au quorum ; un
refus est immédiat ; le même approbateur qui répète la même décision est
idempotent et ne compte pas deux fois. L'arbitrage D12 devient exécutable.

## Readiness de release

`raiton agent readiness` vérifie les décisions D1–D15 signées, la revue de
menace indépendante, l'attestation juridique rétention/résidence, le
propriétaire DSR, la décision de quorum et le rapport NFR de référence. La porte
est aussi exposée par `POST /agents/readiness`, la requête CQRS
`agent.readiness` et la requête GraphQL `readiness`. Voir
[Readiness de release](./release-readiness.fr.md).

## Outbox et jobs

Les événements de cycle de vie passent par une outbox idempotente avant
dispatch. L'outbox gère les clés de déduplication, les retries bornés, le
backoff et la dead-letter :

```ts
await kernel.outbox.stats()
await kernel.outbox.deadLetters()
await kernel.outbox.replayDeadLetter(id)
await kernel.outbox.retryFailed()
```

La CLI `agent outbox` expose les mêmes opérations. `AgentOutboxProcessor`
(`@raiton/agents/jobs/queue`) est le worker de file Raiton optionnel qui déclenche
les mêmes chemins de retry/cleanup ; il ne possède pas de seconde logique métier.

## Harnais NFR

`bun run benchmark:nfr` exécute une campagne locale reproductible (latence du
health-check, 100 runs séquentiels, 100 runs concurrents, propagation du kill
switch, refus de quota) et imprime du JSON. Archiver la sortie avec les preuves
de release ; la certification sur l'environnement de référence reste une
validation externe.

## Diagnostic

`GET /agents/diagnostics`, `kernel.health()` et `raiton agent diagnostics`
retournent `healthy|degraded|unhealthy` avec une remédiation par contrôle. Les
contrôles couvrent capacités, matrice d'opérations de l'adaptateur,
contrat/plage Raiton, fournisseur de modèle, outils, migrations, agents,
observabilité, quotas, kill switches, legal holds, chaîne d'audit et copies
physiques du paquet. Le rapport ne contient ni secret ni PII.
