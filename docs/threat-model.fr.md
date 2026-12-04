# Modèle de menace — @raiton/agents

[English](./threat-model.md) | **Français**

Ce document alimente la revue de sécurité indépendante exigée par la spec §8.4.
C'est une entrée de revue, pas une preuve de revue : l'attestation signée
`threat-model` enregistre le réviseur, l'indépendance et les preuves.

## Actifs

- Définitions, prompts, instructions et versions d'agents.
- Identifiants d'outils, permissions d'egress et registre de confiance MCP.
- Runs, steps, traces, mémoire, approbations, preuves d'audit et preuves DSR.
- Identité tenant/principal, budgets et kill switches.

## Frontières de confiance

1. Client → REST/GraphQL/CQRS/CLI : les champs d'identité sont non fiables.
2. Agent → modèle : prompts et schémas d'outils ; la sortie du modèle est non fiable.
3. Agent → outil/MCP : les sorties sont des données non fiables, jamais des instructions.
4. Cœur → adaptateur : la persistance n'est fiable que via la matrice d'opérations
   déclarée et le CAS.
5. Cœur → vault/compliance : les hooks de politique sont externes et audités.

## Table STRIDE

| Menace | Exemple | Contrôle |
|---|---|---|
| Usurpation | Client fournit `tenantId`, `scopes` ou `decidedBy` | Résolution serveur, `AGENT-1009`, jetons de délégation signés |
| Altération | Réécriture d'une trace ou d'un enregistrement d'audit | Traces append-only avec `contentHash` ; chaîne `previousHash`, `AGENT-5009`/`AGENT-5010` |
| Répudiation | Nier une approbation ou un kill switch | Approbations liées, chaîne d'audit, attestations signées |
| Divulgation | IDOR inter-tenant, PII dans les logs | Autorisation objet, masquage à la source, liste blanche de logs, labels sans tenant |
| Déni de service | Flood de runs/outils, épuisement du budget | Quotas, `sandbox.maxConcurrency`, backpressure, réservation de budget |
| Élévation de privilèges | Escalade de scope, auto-approbation, TOCTOU d'outil | Intersection des scopes, liaison d'approbation, quorum, réautorisation à la reprise |
| Injection de prompt | Une sortie d'outil/MCP demande d'ignorer les instructions | Guardrail de données non fiables, `AGENT-4019`, sorties jamais concaténées aux instructions système |
| Chaîne d'approvisionnement | Serveur MCP non approuvé, double paquet | Registre de confiance, allowlists transport/outils, dérive de schéma, détection de racines |
| Abus de rétention | Legal hold ignoré, DSR laissant des orphelins | Matrice de rétention, priorité du hold, preuve de cascade, attestation DSR |
| Compromission du modèle | Sortie malformée ou coûteuse | Validation, réservation de budget, timeout, replay strict |

## Risques résiduels

- La revue de sécurité indépendante et la validation juridique de la rétention/
  résidence sont des signatures externes, suivies par `agent readiness`.
- La certification NFR sur l'environnement de référence est externe ; un
  résultat local est explicitement non certifiant.
- La sécurité du transport MCP dépend du transport fourni par l'hôte (TLS, auth).
- Le chiffrement vault et l'orchestration compliance dépendent des modules
  intégrateurs ; ce module expose les hooks et les preuves.
