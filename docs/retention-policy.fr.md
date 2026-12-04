# Politique de rétention et de résidence — @raiton/agents

[English](./retention-policy.md) | **Français**

Ce document est l'entrée de revue technique pour la validation juridique exigée
par la spec §8.4. Les valeurs applicables vivent dans
`governance.retentionDays` ; la validation juridique est enregistrée par
l'attestation signée `retention-policy`.

## Matrice de rétention par défaut

| Entité | Classification | Jours par défaut | Purge |
|---|---|---:|---|
| `agents` | interne | conservation | manuelle |
| `versions` | interne | conservation | manuelle |
| `runs` | confidentiel | 30 | cascade |
| `steps` | confidentiel | 30 | cascade |
| `traces` | confidentiel | 30 | cascade |
| `invocations` | confidentiel | 30 | cascade |
| `memories` | personnel | 30 | cascade |
| `approvals` | confidentiel | 30 | cascade |
| `replays` | confidentiel | 30 | cascade |
| `evals` | interne | 90 | cascade |
| `handoffs` | confidentiel | 30 | cascade |
| `delegations` | confidentiel | 30 | cascade |
| `audits` | interne | 365 | manuelle |

Le preset `regulated` porte la rétention des traces et de la mémoire à 365
jours. Chaque entité est classifiée ; une rétention `0` signifie « conserver
jusqu'à revue manuelle », pas « supprimer immédiatement ».

## Legal hold

Un legal hold est évalué avant toute purge et prime toujours. Il est porté sur
`all`, `tenant`, `principal`, `agent` ou `run`, audité au placement et à la
levée, et référencé sur chaque purge bloquée.

## DSR

- L'export rassemble les runs et leurs enfants, mémoires, délégations et
  approbations, applique le même masquage que la consultation et enregistre un
  hash de preuve.
- L'anonymisation remplace les identifiants principal/acteur par
  `anonymizePrefix-<hash>` et efface le contenu des étapes et mémoires.
- La suppression cascade sur steps, traces, invocations, approbations, replays,
  handoffs et mémoires, enregistre les compteurs supprimé/anonymisé/conservé, et
  refuse sous legal hold.
- Le propriétaire DSR est `governance.dsrOwner` ; l'attestation signée
  `dsr-owner` doit y correspondre.

## Résidence

`governance.residency` fixe le défaut global et
`governance.residencyByTenant` le surcharge par tenant lorsque l'adaptateur de
stockage le permet. Le module expose la politique ; l'adaptateur est
responsable du placement physique. Un transfert transfrontalier exige une
attestation juridique signée.

## Questions juridiques ouvertes

1. Les périodes 30/90/365 jours sont-elles acceptables pour chaque entité ?
2. La rétention des preuves d'audit est-elle compatible avec la juridiction ?
3. Une résidence par tenant est-elle requise pour un tenant actif ?
4. La preuve de suppression DSR satisfait-elle l'exigence du régulateur ?
5. Les legal holds sont-ils bornés dans le temps ou revus périodiquement ?
