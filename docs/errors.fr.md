# Catalogue d’erreurs — @raiton/agents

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

## Sécurité

| Code | HTTP | Réessayable | Message | Remédiation |
|---|---|---|---|---|
| `AGENT-9001_SECRET_LEAK_BLOCKED` | 500 | non | Une donnée sensible a été bloquée avant publication. | Masquer la donnée à la source et vérifier la politique de trace. |
| `AGENT-9999_INTERNAL_ERROR` | 500 | oui | Une erreur interne inattendue est survenue. | Consulter les logs masqués et ouvrir un incident. |

