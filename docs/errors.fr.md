# Catalogue d’erreurs — @raiton/agents

[English](./errors.md) | **Français**

Chaque erreur publique porte un code stable, un statut HTTP, un message en français, une remédiation et une ancre de documentation. Une erreur publique ne contient jamais de secret, de jeton ou de donnée personnelle brute.

## Configuration et socle

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-1001_CONFIG_INVALID` | 500 | non | La configuration du module est invalide. | Corriger les champs listés, puis relancer `raiton agent doctor`. |
| `AGENT-1002_CAPABILITY_UNKNOWN` | 500 | non | Une capacité demandée est inconnue. | Utiliser un identifiant ou un code présent dans `raiton agent capabilities`. |
| `AGENT-1003_CAPABILITY_DEPENDENCY_MISSING` | 500 | non | Une capacité requise est désactivée ou absente. | Activer la capacité manquante ou retirer la capacité dépendante. |
| `AGENT-1004_CAPABILITY_NOT_IMPLEMENTED` | 501 | non | Une capacité activée n'est pas disponible dans cette révision. | Désactiver la capacité ou mettre à jour le module. |
| `AGENT-1005_ADAPTER_INCOMPLETE` | 500 | non | Un adaptateur ne couvre pas toutes les opérations requises. | Implémenter les opérations listées ou choisir l'adaptateur de référence. |
| `AGENT-1006_MIGRATION_PENDING` | 503 | non | Une migration est en attente. | Exécuter la migration en environnement contrôlé. |
| `AGENT-1007_DUPLICATE_PACKAGE` | 500 | non | Deux copies du module ou du framework sont présentes. | Dédupliquer les dépendances et reconstruire le graphe. |
| `AGENT-1008_CONFIG_VERSION_UNSUPPORTED` | 500 | non | La version de configuration n'est pas supportée. | Suivre le guide de migration. |
| `AGENT-1009_SCOPE_ESCALATION_BLOCKED` | 403 | non | Un champ client a tenté d'élargir les scopes. | Retirer le champ client ; les scopes sont résolus côté serveur. |

## Définitions et versions

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-2001_AGENT_NOT_FOUND` | 404 | non | L'agent demandé est introuvable. | Vérifier le nom ou l'identifiant, puis relancer `raiton agent list`. |
| `AGENT-2002_AGENT_ALREADY_EXISTS` | 409 | non | Un agent portant ce nom existe déjà. | Choisir un autre nom ou mettre à jour l'agent existant. |
| `AGENT-2003_AGENT_INVALID` | 422 | non | La définition de l'agent est invalide. | Corriger le nom, les instructions, les outils ou les limites. |
| `AGENT-2004_AGENT_VERSION_NOT_FOUND` | 404 | non | La version d'agent demandée est introuvable. | Vérifier l'historique des versions publiées. |
| `AGENT-2005_AGENT_RETIRED` | 410 | non | L'agent est retiré et ne peut plus s'exécuter. | Réactiver une version publiée ou créer un nouvel agent. |
| `AGENT-2006_ARTIFACT_INVALID` | 422 | non | L'artifact *.agent.ts ne respecte pas le contrat attendu. | Exporter une classe décorée avec @Agent et des méthodes @Tool. |

## Outils et bac à sable

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-3001_TOOL_NOT_FOUND` | 404 | non | L'outil demandé est introuvable. | Enregistrer l'outil ou vérifier son nom dans l'inventaire. |
| `AGENT-3002_TOOL_NOT_ALLOWED` | 403 | non | L'outil n'est pas autorisé pour cet agent. | Ajouter l'outil à la définition ou retirer l'appel. |
| `AGENT-3003_TOOL_SCOPE_MISSING` | 403 | non | Un scope requis est absent. | Accorder le scope manquant ou utiliser un outil de moindre privilège. |
| `AGENT-3004_TOOL_INPUT_INVALID` | 422 | non | Les arguments de l'outil ne respectent pas son schéma. | Corriger les arguments ou le schéma d'entrée. |
| `AGENT-3005_TOOL_EXECUTION_FAILED` | 500 | oui | L'outil a échoué pendant son exécution. | Consulter la trace masquée et corriger l'outil. |
| `AGENT-3006_TOOL_TIMEOUT` | 504 | oui | L'outil n'a pas répondu dans le délai imparti. | Réessayer avec un timeout plus large ou un outil de repli. |
| `AGENT-3007_TOOL_DENIED` | 403 | non | L'appel d'outil a été refusé par la politique de sécurité. | Modifier la politique ou l'outil demandé. |
| `AGENT-3008_SANDBOX_LIMIT` | 429 | non | Une limite du bac à sable est atteinte. | Réduire la charge ou relever la limite explicitement. |

## Planification et exécutions

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-4001_RUN_NOT_FOUND` | 404 | non | L'exécution demandée est introuvable. | Vérifier l'identifiant de run ou lister les exécutions récentes. |
| `AGENT-4002_RUN_INVALID_STATE` | 409 | non | L'exécution n'est pas dans un état permettant cette action. | Inspecter le run puis reprendre l'action appropriée. |
| `AGENT-4003_LOOP_LIMIT_EXCEEDED` | 422 | non | La limite d'étapes de l'agent est atteinte. | Relever la limite ou simplifier l'objectif. |
| `AGENT-4004_BUDGET_EXCEEDED` | 402 | non | Le budget de tokens ou de coût est épuisé. | Relever le budget ou réduire le périmètre de l'exécution. |
| `AGENT-4005_RUN_TIMEOUT` | 504 | oui | L'exécution a dépassé son délai maximal. | Réduire le travail ou relever le timeout. |
| `AGENT-4006_MODEL_INVALID_RESPONSE` | 502 | oui | Le modèle a produit une réponse invalide. | Vérifier l'adaptateur de modèle et les sorties structurées. |
| `AGENT-4007_MODEL_UNAVAILABLE` | 503 | oui | Le modèle est indisponible. | Vérifier @raiton/ai et la santé du fournisseur. |
| `AGENT-4008_IDEMPOTENCY_CONFLICT` | 409 | non | La clé d'idempotence est déjà utilisée avec une charge différente. | Utiliser une nouvelle clé ou rejouer la requête d'origine. |
| `AGENT-4009_HANDOFF_INVALID` | 422 | non | Le contrat de passage entre agents est invalide. | Vérifier l'agent cible, son scope et son contrat d'entrée. |
| `AGENT-4010_RUN_CANCELLED` | 409 | non | L'exécution a été annulée. | Relancer une nouvelle exécution si nécessaire. |
| `AGENT-4011_BUDGET_RESERVATION_FAILED` | 402 | non | La réservation de budget n'a pas pu être accordée. | Relever le budget ou réduire le périmètre du handoff. |
| `AGENT-4012_RUN_LEASE_LOST` | 409 | non | Le writer a perdu son lease. | Reprendre ou clôturer explicitement l'exécution. |
| `AGENT-4013_RUN_NOT_RESUMABLE` | 409 | non | L'état persisté ne permet pas une reprise sûre. | Créer une nouvelle exécution ou inspecter la trace. |
| `AGENT-4014_APPROVAL_BINDING_MISMATCH` | 409 | non | L'approbation ne correspond plus à l'action exacte. | Créer une nouvelle demande d'approbation. |
| `AGENT-4015_SELF_APPROVAL_DENIED` | 403 | non | L'auto-approbation est interdite par défaut. | Faire décider l'action par un autre principal. |
| `AGENT-4016_TOOL_VERSION_DRIFT` | 409 | non | La version ou le hash d'outil a changé. | Réenregistrer l'outil et recréer la demande. |
| `AGENT-4017_TOOL_OUTPUT_INVALID` | 502 | non | Le résultat d'outil ne respecte pas son schéma de sortie. | Corriger l'outil ou son schéma de sortie. |
| `AGENT-4018_CONTEXT_LIMIT_EXCEEDED` | 413 | non | Le contexte dépasse le plafond autorisé. | Réduire l'entrée ou activer une politique de troncature. |
| `AGENT-4019_PROMPT_INJECTION_BLOCKED` | 422 | non | Le guardrail a bloqué une sortie non fiable. | Inspecter la source et assainir la donnée. |
| `AGENT-4020_RATE_LIMITED` | 429 | oui | Le quota ou la limite de débit est atteint. | Réduire la cadence ou relever la limite explicitement. |
| `AGENT-4021_HANDOFF_DEPTH_EXCEEDED` | 422 | non | La profondeur maximale de handoff est dépassée. | Réduire la chaîne de délégation ou relever maxDepth. |
| `AGENT-4022_HANDOFF_CYCLE_DETECTED` | 422 | non | Un cycle de handoff a été détecté. | Cibler un agent hors de la chaîne d'ascendance. |
| `AGENT-4023_DELEGATION_TOKEN_INVALID` | 401 | non | Le jeton de délégation est invalide. | Émettre un nouveau jeton via l'échange autorisé. |
| `AGENT-4024_DELEGATION_TOKEN_EXPIRED` | 401 | non | Le jeton de délégation a expiré. | Émettre un nouveau jeton avec une durée adaptée. |
| `AGENT-4025_DELEGATION_AUDIENCE_MISMATCH` | 403 | non | Le jeton de délégation ne cible pas l'audience demandée. | Émettre un jeton pour l'audience correcte. |
| `AGENT-4026_DELEGATION_REPLAY` | 409 | non | Le jeton de délégation a déjà été consommé. | Émettre un nouveau jeton à usage unique. |
| `AGENT-4027_MCP_SERVER_NOT_TRUSTED` | 403 | non | Le serveur MCP n'est pas approuvé. | Enregistrer le serveur dans le registre de confiance. |
| `AGENT-4028_MCP_TOOL_NOT_ALLOWED` | 403 | non | L'outil MCP n'est pas dans l'allowlist du serveur. | Ajouter l'outil à l'allowlist ou retirer l'appel. |
| `AGENT-4029_MCP_SCHEMA_DRIFT` | 409 | non | Le schéma de l'outil MCP a dérivé depuis la découverte. | Réapprouver le serveur et republier ses outils. |
| `AGENT-4030_MCP_QUOTA_EXCEEDED` | 429 | oui | Le quota du serveur MCP est atteint. | Réduire la cadence ou relever le quota. |
| `AGENT-4031_MCP_TRANSPORT_DENIED` | 403 | non | Le transport MCP n'est pas autorisé. | Utiliser un transport présent dans mcp.client.allowedTransports. |

## Identité, approbations et traces

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-5001_IDENTITY_REQUIRED` | 401 | non | Une identité d'agent est requise. | Configurer le principal, le propriétaire et les scopes. |
| `AGENT-5002_IDENTITY_REVOKED` | 403 | non | L'identité de l'agent est suspendue ou révoquée. | Réactiver l'identité ou utiliser un autre agent. |
| `AGENT-5003_APPROVAL_NOT_FOUND` | 404 | non | La demande d'approbation est introuvable. | Vérifier l'identifiant ou lister les approbations en attente. |
| `AGENT-5004_APPROVAL_EXPIRED` | 410 | non | La demande d'approbation a expiré. | Créer une nouvelle exécution ou relever le délai explicitement. |
| `AGENT-5005_APPROVAL_ALREADY_DECIDED` | 409 | non | La demande d'approbation a déjà été tranchée. | Inspecter la décision existante. |
| `AGENT-5006_APPROVAL_DENIED` | 403 | non | L'action a été refusée par l'approbateur. | Modifier l'objectif ou demander une nouvelle approbation. |
| `AGENT-5007_TRACE_NOT_FOUND` | 404 | non | La trace demandée est introuvable. | Vérifier l'identifiant de run ou activer la capacité traces. |
| `AGENT-5008_REPLAY_MISMATCH` | 409 | non | Le replay diffère de la trajectoire d'origine. | Comparer les versions d'agent, d'outils et de modèle. |
| `AGENT-5009_TRACE_HASH_MISMATCH` | 409 | non | La trace ne correspond plus à son hash attendu. | Restaurer la trace d'origine ou ouvrir un incident. |
| `AGENT-5010_AUDIT_CHAIN_BROKEN` | 500 | non | La chaîne de preuve d'audit est interrompue. | Vérifier les écritures d'audit et ouvrir un incident. |

## Mémoire

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-6001_MEMORY_DISABLED` | 409 | non | La mémoire est désactivée pour ce module ou cet agent. | Activer la mémoire dans la configuration ou la définition. |
| `AGENT-6002_MEMORY_RECORD_NOT_FOUND` | 404 | non | Le souvenir demandé est introuvable. | Vérifier la clé, le scope et le principal. |

## Évaluations

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-7001_EVAL_DATASET_INVALID` | 422 | non | Le jeu de scénarios d'évaluation est invalide. | Vérifier le format JSON et les champs obligatoires. |
| `AGENT-7002_EVAL_GATE_FAILED` | 422 | non | La porte d'évaluation bloque le déploiement. | Corriger les scénarios fautifs ou réviser le seuil avec preuve. |
| `AGENT-7003_EVAL_BASELINE_MISSING` | 422 | non | Aucune baseline versionnée n'est disponible. | Publier une baseline avant d'activer la porte. |

## Sécurité

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-9001_SECRET_LEAK_BLOCKED` | 500 | non | Une donnée sensible a été bloquée avant publication. | Masquer la donnée à la source et vérifier la politique de trace. |
| `AGENT-9002_PII_REDACTION_FAILED` | 500 | non | Le masquage a échoué ; la publication est bloquée. | Corriger la politique de masquage et rejouer. |
| `AGENT-9003_EGRESS_DENIED` | 403 | non | Un outil a tenté un accès réseau non déclaré. | Déclarer l'egress de l'outil ou retirer l'appel. |
| `AGENT-9999_INTERNAL_ERROR` | 500 | oui | Une erreur interne inattendue est survenue. | Consulter les logs masqués et ouvrir un incident. |

