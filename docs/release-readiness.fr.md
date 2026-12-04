# Readiness de release — @raiton/agents

[English](./release-readiness.md) | **Français**

La spec §8.4 exige des décisions et attestations externes. Le module porte la
vérification, le format de preuve signée et la porte ; les propriétaires
produit, sécurité, juridique et conformité portent les signatures.

## Arborescence des preuves

```text
release/
  decisions.json      # décisions D1..D15 signées
  attestations.json   # threat-model, retention-policy, dsr-owner, quorum, nfr
  nfr.json            # sortie de benchmark:nfr sur l'environnement de référence
```

Les fichiers sont versionnés dans le dépôt. Une signature absente ou invalide
bloque la release ; elle n'est jamais acceptée silencieusement.

## Signer une décision (D1–D15)

```bash
export RAITON_AGENTS_ATTESTATION_KEY="<clé-de-vérification-partagée>"
bunx raiton agent decide D12 \
  --decision accepted \
  --owner "product-owner" \
  --role "product-owner" \
  --evidence "specs/001-agents-foundation/spec.md" \
  --json
```

`--decision` accepte `accepted`, `rejected` ou `deferred`. L'enregistrement est
signé HMAC-SHA256 sur une charge canonique (kind, id, owner, role, subject,
indépendance, horodatage, preuves triées, note).

## Signer une attestation externe

```bash
bunx raiton agent attest threat-model \
  --owner "independent-reviewer" --role "security-reviewer" --independent \
  --evidence "docs/threat-model.md" --json

bunx raiton agent attest retention-policy \
  --owner "legal" --role "legal" --subject validated --json

bunx raiton agent attest dsr-owner \
  --owner "compliance" --role "compliance" --subject "@raiton/compliance" --json

bunx raiton agent attest quorum \
  --owner "product-owner" --role "product-owner" --subject single --json
```

`quorum` doit correspondre à `approval.quorum` : `single` avec un approbateur,
`quorum` avec deux ou plus. `dsr-owner` doit correspondre à
`governance.dsrOwner`.

## Campagne NFR

```bash
NFR_ENVIRONMENT=reference bun run benchmark:nfr \
  --environment reference \
  --runs 100 --concurrency 100 \
  --output release/nfr.json
```

Le harnais mesure health p95, run p95, 100 runs concurrents, la propagation du
kill switch, le refus de quota et une reprise après redémarrage (RPO/RTO). Il
sort en erreur si une cible échoue. `release/nfr.example.json` documente la
forme attendue ; un rapport `local-memory` est explicitement non certifiant.

## Porte

```bash
bunx raiton agent readiness --key-env RAITON_AGENTS_ATTESTATION_KEY --json
```

Le rapport vérifie :

- toutes les décisions D1–D15 signées et `accepted` ;
- revue de menace signée par un réviseur sécurité indépendant ;
- politique de rétention/résidence signée par le juridique (voir
  [Politique de rétention](./retention-policy.fr.md)) ;
- propriétaire DSR signé par la conformité et égal à `governance.dsrOwner` ;
- décision de quorum cohérente avec `approval.quorum` ;
- cibles NFR atteintes sur un environnement non local.

`status = "ready"` uniquement si tous les contrôles passent. La requête CQRS
`agent.readiness` expose la même porte aux applications.

## Support du quorum

`approval.quorum` (défaut `1`) et `AgentApprovalPolicy.quorum` permettent un
quorum par agent. Une approbation reste `pending` tant que le nombre requis
d'approbateurs distincts n'a pas accepté ; un refus est immédiat ; une décision
répétée par le même approbateur est idempotente et ne compte pas deux fois.
L'arbitrage D12 devient donc exécutable, pas seulement documentaire.
