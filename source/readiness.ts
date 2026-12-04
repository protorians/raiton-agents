import type {AgentsConfig} from "./types.ts"
import {
  ATTESTATION_KEY_ENV,
  isAttestation,
  verifyAttestation,
  type SignedAttestation,
} from "./attestation.ts"

export interface DecisionCatalogEntry {
  id: string
  title: string
  recommendation: string
}

export const DECISION_CATALOG: readonly DecisionCatalogEntry[] = [
  {id: "D1", title: "Périmètre v0.1", recommendation: "Les capacités déjà implémentées ; handoff/delegation/MCP en v0.2/v0.3."},
  {id: "D2", title: "Sémantique de maxSteps", recommendation: "Tours de modèle ; les lignes de trace ont leur propre plafond."},
  {id: "D3", title: "Attente d'approbation", recommendation: "Exclue du timeout d'exécution ; échéance d'approbation séparée."},
  {id: "D4", title: "Scopes", recommendation: "Calculés serveur uniquement ; champ client rejeté."},
  {id: "D5", title: "Tenant en mode multi", recommendation: "Obligatoire et résolu serveur ; absence = refus."},
  {id: "D6", title: "Replay par défaut", recommendation: "strict (enregistré) ; live explicite."},
  {id: "D7", title: "Version d'outil", recommendation: "Épinglée par run et par approbation."},
  {id: "D8", title: "Auto-approbation", recommendation: "Interdite par défaut, activable par politique explicite et auditée."},
  {id: "D9", title: "Capture des prompts", recommendation: "Aucune capture brute par défaut ; trace masquée seulement."},
  {id: "D10", title: "Coût", recommendation: "Réservation avant action payante, réconciliation après, devise unique par tenant."},
  {id: "D11", title: "Adaptateurs de référence", recommendation: "Mémoire en v0.1 ; SQL Postgres en v0.2."},
  {id: "D12", title: "Quorum d'approbation", recommendation: "Un approbateur en v0.1 ; quorum distinct configurable."},
  {id: "D13", title: "MCP", recommendation: "Registre de confiance obligatoire, transport allowlisté, dérive bloquante."},
  {id: "D14", title: "Rétention", recommendation: "Matrice par entité, purge prouvée, legal hold prioritaire."},
  {id: "D15", title: "Suppression", recommendation: "Cascade run → steps → trace → invocations → approvals → replays, avec preuve."},
]

export interface NfrReport {
  environment?: string
  health?: {p95Ms?: number}
  runs?: {p95Ms?: number}
  concurrency?: {failures?: number}
  killSwitchPropagation?: {ok?: boolean}
  quotaRefusal?: {ok?: boolean}
  recovery?: {rpo?: number; rtoMs?: number}
  [key: string]: unknown
}

export interface NfrTargets {
  healthP95Ms: number
  runsP95Ms: number
  concurrencyFailures: number
  maxRpo: number
  maxRtoMs: number
}

export const DEFAULT_NFR_TARGETS: NfrTargets = {
  healthP95Ms: 200,
  runsP95Ms: 300,
  concurrencyFailures: 0,
  maxRpo: 0,
  maxRtoMs: 5 * 60 * 1000,
}

export interface ReadinessEvidence {
  decisions?: Record<string, SignedAttestation>
  attestations?: SignedAttestation[]
  nfr?: NfrReport | null
}

export type ReadinessStatus = "pass" | "fail" | "pending"

export interface ReadinessCheck {
  id: string
  label: string
  status: ReadinessStatus
  detail: string
  remediation: string
}

export interface ReadinessReport {
  status: "ready" | "blocked"
  generatedAt: string
  checks: ReadinessCheck[]
  summary: {passed: number; failed: number; pending: number}
}

export interface ReadinessOptions {
  key?: string | null
  allowLocalEnvironment?: boolean
  targets?: Partial<NfrTargets>
}

function check(
  id: string,
  label: string,
  status: ReadinessStatus,
  detail: string,
  remediation: string,
): ReadinessCheck {
  return {id, label, status, detail, remediation}
}

function allAttestations(evidence: ReadinessEvidence): SignedAttestation[] {
  const values = [
    ...Object.values(evidence.decisions ?? {}),
    ...(evidence.attestations ?? []),
  ].filter(isAttestation)
  const unique = new Map<string, SignedAttestation>()
  for (const attestation of values) unique.set(`${attestation.kind}:${attestation.id}`, attestation)
  return [...unique.values()]
}

function verified(record: SignedAttestation | undefined, key: string | null | undefined): boolean {
  if (!record || !key) return false
  return verifyAttestation(record, key)
}

/**
 * Release readiness gate for the external validations in spec §8.4. The module
 * owns the checks and the signed evidence format; the signatures themselves are
 * produced by the product, security, legal and compliance owners.
 */
export function evaluateReadiness(
  evidence: ReadinessEvidence,
  config: AgentsConfig,
  options: ReadinessOptions = {},
): ReadinessReport {
  const key = options.key ?? null
  const targets = {...DEFAULT_NFR_TARGETS, ...(options.targets ?? {})}
  const checks: ReadinessCheck[] = []

  if (!key) {
    checks.push(check(
      "attestation-key",
      "Clé de vérification des attestations",
      "pending",
      "Aucune clé d'attestation fournie.",
      `Définir ${ATTESTATION_KEY_ENV} ou passer --key-env.`,
    ))
  }

  for (const decision of DECISION_CATALOG) {
    const record = evidence.decisions?.[decision.id]
      ?? allAttestations(evidence).find(item => item.kind === "decision" && item.id === decision.id)
    if (!record) {
      checks.push(check(
        `decision:${decision.id}`,
        decision.title,
        "pending",
        `Décision ${decision.id} absente. Recommandation : ${decision.recommendation}`,
        `Enregistrer ${decision.id} avec \`raiton agent decide ${decision.id} --owner <owner> --decision accepted\`.`,
      ))
      continue
    }
    const valid = verified(record, key)
    const accepted = record.subject === "accepted"
    checks.push(check(
      `decision:${decision.id}`,
      decision.title,
      valid && accepted ? "pass" : "fail",
      !valid
        ? `Signature invalide pour ${decision.id}.`
        : accepted
          ? `Acceptée par ${record.owner} (${record.role}).`
          : `Statut « ${record.subject ?? "inconnu"} » : décision non acceptée.`,
      `Faire signer ${decision.id} par le propriétaire produit et le responsable sécurité.`,
    ))
  }

  const threat = allAttestations(evidence).find(item => item.kind === "threat-model")
  checks.push(check(
    "threat-model",
    "Revue de menace indépendante",
    verified(threat, key) && threat?.independent === true && /security|sécurité/i.test(threat?.role ?? "")
      ? "pass"
      : "pending",
    threat
      ? `Attestation ${threat.id} par ${threat.owner} (${threat.role}).`
      : "Aucune revue de menace indépendante enregistrée.",
    "Faire signer une attestation threat-model par un réviseur sécurité indépendant.",
  ))

  const retention = allAttestations(evidence).find(item => item.kind === "retention-policy")
  checks.push(check(
    "retention-policy",
    "Politique de rétention et résidence validée juridiquement",
    verified(retention, key) && /legal|juridique/i.test(retention?.role ?? "") ? "pass" : "pending",
    retention ? `Attestation ${retention.id} par ${retention.owner}.` : "Aucune validation juridique enregistrée.",
    "Faire signer une attestation retention-policy par le responsable juridique.",
  ))

  const dsr = allAttestations(evidence).find(item => item.kind === "dsr-owner")
  checks.push(check(
    "dsr-owner",
    "Propriétaire DSR confirmé avec @raiton/compliance",
    verified(dsr, key) && /compliance|conformité/i.test(dsr?.role ?? "") && dsr?.subject === config.governance.dsrOwner
      ? "pass"
      : "pending",
    dsr
      ? `Attestation ${dsr.id} (${dsr.subject ?? "sujet absent"}), attendu ${config.governance.dsrOwner}.`
      : `Aucune confirmation pour ${config.governance.dsrOwner}.`,
    "Faire signer une attestation dsr-owner par le propriétaire conformité.",
  ))

  const quorumExpected = config.approval.quorum > 1 ? "quorum" : "single"
  const quorum = allAttestations(evidence).find(item => item.kind === "quorum")
  checks.push(check(
    "approval-quorum",
    "Quorum d'approbation arbitré",
    verified(quorum, key) && quorum?.subject === quorumExpected ? "pass" : "pending",
    quorum
      ? `Attestation ${quorum.id} (${quorum.subject ?? "sujet absent"}), configuration : ${quorumExpected}.`
      : `Configuration actuelle : ${quorumExpected}.`,
    "Faire signer une attestation quorum (single ou quorum) cohérente avec approval.quorum.",
  ))

  const nfr = evidence.nfr
  const environment = String(nfr?.environment ?? "")
  const local = environment === "local-memory" || environment === "local"
  const nfrChecks: Array<[string, string, boolean, string]> = [
    ["nfr-health", "Health-check p95", Number(nfr?.health?.p95Ms ?? Number.POSITIVE_INFINITY) <= targets.healthP95Ms, `p95=${nfr?.health?.p95Ms ?? "absent"} ms, cible ${targets.healthP95Ms} ms`],
    ["nfr-runs", "Latence des runs p95", Number(nfr?.runs?.p95Ms ?? Number.POSITIVE_INFINITY) <= targets.runsP95Ms, `p95=${nfr?.runs?.p95Ms ?? "absent"} ms, cible ${targets.runsP95Ms} ms`],
    ["nfr-concurrency", "Runs concurrents sans perte", Number(nfr?.concurrency?.failures ?? Number.POSITIVE_INFINITY) <= targets.concurrencyFailures, `échecs=${nfr?.concurrency?.failures ?? "absent"}`],
    ["nfr-kill-switch", "Propagation du kill switch", nfr?.killSwitchPropagation?.ok === true, `ok=${nfr?.killSwitchPropagation?.ok ?? "absent"}`],
    ["nfr-quota", "Refus de quota explicite", nfr?.quotaRefusal?.ok === true, `ok=${nfr?.quotaRefusal?.ok ?? "absent"}`],
    ["nfr-rpo", "RPO des écritures confirmées", Number(nfr?.recovery?.rpo ?? Number.POSITIVE_INFINITY) <= targets.maxRpo, `RPO=${nfr?.recovery?.rpo ?? "absent"}`],
    ["nfr-rto", "RTO de reprise", Number(nfr?.recovery?.rtoMs ?? Number.POSITIVE_INFINITY) <= targets.maxRtoMs, `RTO=${nfr?.recovery?.rtoMs ?? "absent"} ms, cible ${targets.maxRtoMs} ms`],
  ]
  for (const [id, label, passed, detail] of nfrChecks) {
    checks.push(check(
      id,
      label,
      passed ? "pass" : "fail",
      detail,
      "Exécuter `bun run benchmark:nfr` sur l'environnement de référence et archiver le rapport.",
    ))
  }
  checks.push(check(
    "nfr-environment",
    "Environnement de référence",
    !local || options.allowLocalEnvironment ? "pass" : "fail",
    local ? `Rapport local (${environment || "inconnu"}) ; non certifiant.` : `Environnement : ${environment || "inconnu"}.`,
    "Exécuter la campagne sur l'environnement de référence (NFR_ENVIRONMENT=reference).",
  ))

  const summary = {
    passed: checks.filter(item => item.status === "pass").length,
    failed: checks.filter(item => item.status === "fail").length,
    pending: checks.filter(item => item.status === "pending").length,
  }
  return {
    status: summary.failed === 0 && summary.pending === 0 ? "ready" : "blocked",
    generatedAt: new Date().toISOString(),
    checks,
    summary,
  }
}

export function missingDecisions(evidence: ReadinessEvidence): string[] {
  return DECISION_CATALOG
    .filter(decision => !evidence.decisions?.[decision.id])
    .map(decision => decision.id)
}
