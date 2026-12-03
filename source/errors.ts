/**
 * Stable public error catalogue of @raiton/agents.
 *
 * Codes never change meaning. Every code carries an HTTP status, a retryable
 * flag, a French message (default), a remediation and a documentation anchor.
 * A public error never contains a secret, a token or raw PII.
 */
import {redactValue} from "./utils/redact.ts"

export interface AgentErrorDefinition {
  code: string
  status: number
  message: string
  retryable: boolean
  remediation: string
  docsUrl: string
}

const DOCS = "https://github.com/protorians/raiton-agents/blob/main/docs/errors.md"

function define(
  code: string,
  status: number,
  message: string,
  remediation: string,
  retryable = false,
): AgentErrorDefinition {
  return {code, status, message, remediation, retryable, docsUrl: `${DOCS}#${code.toLowerCase()}`}
}

export const AGENT_ERRORS = {
  // 1. Configuration and foundation
  CONFIG_INVALID: define("AGENT-1001_CONFIG_INVALID", 500, "La configuration du module est invalide.", "Corriger les champs listés, puis relancer `raiton agent doctor`."),
  CAPABILITY_UNKNOWN: define("AGENT-1002_CAPABILITY_UNKNOWN", 500, "Une capacité demandée est inconnue.", "Utiliser un identifiant ou un code présent dans `raiton agent capabilities`."),
  CAPABILITY_DEPENDENCY_MISSING: define("AGENT-1003_CAPABILITY_DEPENDENCY_MISSING", 500, "Une capacité requise est désactivée ou absente.", "Activer la capacité manquante ou retirer la capacité dépendante."),
  CAPABILITY_NOT_IMPLEMENTED: define("AGENT-1004_CAPABILITY_NOT_IMPLEMENTED", 501, "Une capacité activée n'est pas disponible dans cette révision.", "Désactiver la capacité ou mettre à jour le module."),
  ADAPTER_INCOMPLETE: define("AGENT-1005_ADAPTER_INCOMPLETE", 500, "Un adaptateur ne couvre pas toutes les opérations requises.", "Implémenter les opérations listées ou choisir l'adaptateur de référence."),
  MIGRATION_PENDING: define("AGENT-1006_MIGRATION_PENDING", 503, "Une migration est en attente.", "Exécuter la migration en environnement contrôlé."),
  DUPLICATE_PACKAGE: define("AGENT-1007_DUPLICATE_PACKAGE", 500, "Deux copies du module ou du framework sont présentes.", "Dédupliquer les dépendances et reconstruire le graphe."),
  CONFIG_VERSION_UNSUPPORTED: define("AGENT-1008_CONFIG_VERSION_UNSUPPORTED", 500, "La version de configuration n'est pas supportée.", "Suivre le guide de migration."),

  // 2. Definitions and versions
  AGENT_NOT_FOUND: define("AGENT-2001_AGENT_NOT_FOUND", 404, "L'agent demandé est introuvable.", "Vérifier le nom ou l'identifiant, puis relancer `raiton agent list`."),
  AGENT_ALREADY_EXISTS: define("AGENT-2002_AGENT_ALREADY_EXISTS", 409, "Un agent portant ce nom existe déjà.", "Choisir un autre nom ou mettre à jour l'agent existant."),
  AGENT_INVALID: define("AGENT-2003_AGENT_INVALID", 422, "La définition de l'agent est invalide.", "Corriger le nom, les instructions, les outils ou les limites."),
  AGENT_VERSION_NOT_FOUND: define("AGENT-2004_AGENT_VERSION_NOT_FOUND", 404, "La version d'agent demandée est introuvable.", "Vérifier l'historique des versions publiées."),
  AGENT_RETIRED: define("AGENT-2005_AGENT_RETIRED", 410, "L'agent est retiré et ne peut plus s'exécuter.", "Réactiver une version publiée ou créer un nouvel agent."),
  ARTIFACT_INVALID: define("AGENT-2006_ARTIFACT_INVALID", 422, "L'artifact *.agent.ts ne respecte pas le contrat attendu.", "Exporter une classe décorée avec @Agent et des méthodes @Tool."),

  // 3. Tools and sandbox
  TOOL_NOT_FOUND: define("AGENT-3001_TOOL_NOT_FOUND", 404, "L'outil demandé est introuvable.", "Enregistrer l'outil ou vérifier son nom dans l'inventaire."),
  TOOL_NOT_ALLOWED: define("AGENT-3002_TOOL_NOT_ALLOWED", 403, "L'outil n'est pas autorisé pour cet agent.", "Ajouter l'outil à la définition ou retirer l'appel."),
  TOOL_SCOPE_MISSING: define("AGENT-3003_TOOL_SCOPE_MISSING", 403, "Un scope requis est absent.", "Accorder le scope manquant ou utiliser un outil de moindre privilège."),
  TOOL_INPUT_INVALID: define("AGENT-3004_TOOL_INPUT_INVALID", 422, "Les arguments de l'outil ne respectent pas son schéma.", "Corriger les arguments ou le schéma d'entrée."),
  TOOL_EXECUTION_FAILED: define("AGENT-3005_TOOL_EXECUTION_FAILED", 500, "L'outil a échoué pendant son exécution.", "Consulter la trace masquée et corriger l'outil.", true),
  TOOL_TIMEOUT: define("AGENT-3006_TOOL_TIMEOUT", 504, "L'outil n'a pas répondu dans le délai imparti.", "Réessayer avec un timeout plus large ou un outil de repli.", true),
  TOOL_DENIED: define("AGENT-3007_TOOL_DENIED", 403, "L'appel d'outil a été refusé par la politique de sécurité.", "Modifier la politique ou l'outil demandé."),
  SANDBOX_LIMIT: define("AGENT-3008_SANDBOX_LIMIT", 429, "Une limite du bac à sable est atteinte.", "Réduire la charge ou relever la limite explicitement."),

  // 4. Planning and runs
  RUN_NOT_FOUND: define("AGENT-4001_RUN_NOT_FOUND", 404, "L'exécution demandée est introuvable.", "Vérifier l'identifiant de run ou lister les exécutions récentes."),
  RUN_INVALID_STATE: define("AGENT-4002_RUN_INVALID_STATE", 409, "L'exécution n'est pas dans un état permettant cette action.", "Inspecter le run puis reprendre l'action appropriée."),
  LOOP_LIMIT_EXCEEDED: define("AGENT-4003_LOOP_LIMIT_EXCEEDED", 422, "La limite d'étapes de l'agent est atteinte.", "Relever la limite ou simplifier l'objectif."),
  BUDGET_EXCEEDED: define("AGENT-4004_BUDGET_EXCEEDED", 402, "Le budget de tokens ou de coût est épuisé.", "Relever le budget ou réduire le périmètre de l'exécution."),
  RUN_TIMEOUT: define("AGENT-4005_RUN_TIMEOUT", 504, "L'exécution a dépassé son délai maximal.", "Réduire le travail ou relever le timeout.", true),
  MODEL_INVALID_RESPONSE: define("AGENT-4006_MODEL_INVALID_RESPONSE", 502, "Le modèle a produit une réponse invalide.", "Vérifier l'adaptateur de modèle et les sorties structurées.", true),
  MODEL_UNAVAILABLE: define("AGENT-4007_MODEL_UNAVAILABLE", 503, "Le modèle est indisponible.", "Vérifier @raiton/ai et la santé du fournisseur.", true),
  IDEMPOTENCY_CONFLICT: define("AGENT-4008_IDEMPOTENCY_CONFLICT", 409, "La clé d'idempotence est déjà utilisée avec une charge différente.", "Utiliser une nouvelle clé ou rejouer la requête d'origine."),
  HANDOFF_INVALID: define("AGENT-4009_HANDOFF_INVALID", 422, "Le contrat de passage entre agents est invalide.", "Vérifier l'agent cible, son scope et son contrat d'entrée."),
  RUN_CANCELLED: define("AGENT-4010_RUN_CANCELLED", 409, "L'exécution a été annulée.", "Relancer une nouvelle exécution si nécessaire."),

  // 5. Identity, approvals and traces
  IDENTITY_REQUIRED: define("AGENT-5001_IDENTITY_REQUIRED", 401, "Une identité d'agent est requise.", "Configurer le principal, le propriétaire et les scopes."),
  IDENTITY_REVOKED: define("AGENT-5002_IDENTITY_REVOKED", 403, "L'identité de l'agent est suspendue ou révoquée.", "Réactiver l'identité ou utiliser un autre agent."),
  APPROVAL_NOT_FOUND: define("AGENT-5003_APPROVAL_NOT_FOUND", 404, "La demande d'approbation est introuvable.", "Vérifier l'identifiant ou lister les approbations en attente."),
  APPROVAL_EXPIRED: define("AGENT-5004_APPROVAL_EXPIRED", 410, "La demande d'approbation a expiré.", "Créer une nouvelle exécution ou relever le délai explicitement."),
  APPROVAL_ALREADY_DECIDED: define("AGENT-5005_APPROVAL_ALREADY_DECIDED", 409, "La demande d'approbation a déjà été tranchée.", "Inspecter la décision existante."),
  APPROVAL_DENIED: define("AGENT-5006_APPROVAL_DENIED", 403, "L'action a été refusée par l'approbateur.", "Modifier l'objectif ou demander une nouvelle approbation."),
  TRACE_NOT_FOUND: define("AGENT-5007_TRACE_NOT_FOUND", 404, "La trace demandée est introuvable.", "Vérifier l'identifiant de run ou activer la capacité traces."),
  REPLAY_MISMATCH: define("AGENT-5008_REPLAY_MISMATCH", 409, "Le replay diffère de la trajectoire d'origine.", "Comparer les versions d'agent, d'outils et de modèle."),

  // 6. Memory and evaluation
  MEMORY_DISABLED: define("AGENT-6001_MEMORY_DISABLED", 409, "La mémoire est désactivée pour ce module ou cet agent.", "Activer la mémoire dans la configuration ou la définition."),
  MEMORY_RECORD_NOT_FOUND: define("AGENT-6002_MEMORY_RECORD_NOT_FOUND", 404, "Le souvenir demandé est introuvable.", "Vérifier la clé, le scope et le principal."),
  EVAL_DATASET_INVALID: define("AGENT-7001_EVAL_DATASET_INVALID", 422, "Le jeu de scénarios d'évaluation est invalide.", "Vérifier le format JSON et les champs obligatoires."),
  EVAL_GATE_FAILED: define("AGENT-7002_EVAL_GATE_FAILED", 422, "La porte d'évaluation bloque le déploiement.", "Corriger les scénarios fautifs ou réviser le seuil avec preuve."),
  SECRET_LEAK_BLOCKED: define("AGENT-9001_SECRET_LEAK_BLOCKED", 500, "Une donnée sensible a été bloquée avant publication.", "Masquer la donnée à la source et vérifier la politique de trace."),
  INTERNAL_ERROR: define("AGENT-9999_INTERNAL_ERROR", 500, "Une erreur interne inattendue est survenue.", "Consulter les logs masqués et ouvrir un incident.", true),
} as const

export type AgentErrorKey = keyof typeof AGENT_ERRORS

export class AgentError extends Error {
  public readonly code: string
  public readonly status: number
  public readonly retryable: boolean
  public readonly remediation: string
  public readonly details?: Record<string, unknown>
  public readonly docsUrl: string

  constructor(
    definition: AgentErrorDefinition | string,
    details?: Record<string, unknown>,
    message?: string,
  ) {
    const resolved = typeof definition === "string"
      ? Object.values(AGENT_ERRORS).find(error => error.code === definition) ?? AGENT_ERRORS.CONFIG_INVALID
      : definition
    super(message ?? resolved.message)
    this.name = "AgentError"
    this.code = resolved.code
    this.status = resolved.status
    this.retryable = resolved.retryable
    this.remediation = resolved.remediation
    this.details = details
    this.docsUrl = resolved.docsUrl
  }

  toJSON(): Record<string, unknown> {
    return {
      error: true,
      code: this.code,
      status: this.status,
      message: this.message,
      retryable: this.retryable,
      remediation: this.remediation,
      ...(this.details ? {details: redactValue(this.details) as Record<string, unknown>} : {}),
      docsUrl: this.docsUrl,
    }
  }
}

export function isAgentError(error: unknown): error is AgentError {
  return error instanceof AgentError
    || Boolean(error && typeof error === "object" && (error as any).name === "AgentError" && typeof (error as any).code === "string")
}

export function errorFor(code: string): AgentErrorDefinition {
  return Object.values(AGENT_ERRORS).find(error => error.code === code) ?? AGENT_ERRORS.CONFIG_INVALID
}
