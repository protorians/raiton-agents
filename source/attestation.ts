import {createHmac, timingSafeEqual} from "node:crypto"
import {stableStringify} from "./utils/redact.ts"

export type AttestationKind =
  | "decision"
  | "threat-model"
  | "retention-policy"
  | "dsr-owner"
  | "quorum"
  | "nfr"

export interface AttestationInput {
  kind: AttestationKind
  id: string
  owner: string
  role: string
  subject?: string | null
  independent?: boolean
  decidedAt?: string
  evidence: string[]
  note?: string | null
}

export interface SignedAttestation extends AttestationInput {
  decidedAt: string
  signature: string
}

export const ATTESTATION_KEY_ENV = "RAITON_AGENTS_ATTESTATION_KEY"

export function signingKeyFromEnv(name = ATTESTATION_KEY_ENV): string | null {
  const value = process.env[name]
  return value && value.trim() ? value.trim() : null
}

export function attestationPayload(input: AttestationInput): string {
  return stableStringify({
    kind: input.kind,
    id: input.id,
    owner: input.owner,
    role: input.role,
    subject: input.subject ?? null,
    independent: input.independent ?? false,
    decidedAt: input.decidedAt,
    evidence: [...input.evidence].sort(),
    note: input.note ?? null,
  })
}

export function signAttestation(input: AttestationInput, key: string): SignedAttestation {
  if (!key || !key.trim()) throw new Error("Une clé d'attestation non vide est requise.")
  const decidedAt = input.decidedAt ?? new Date().toISOString()
  const payload = attestationPayload({...input, decidedAt})
  const signature = `hmac-sha256:${createHmac("sha256", key).update(payload).digest("hex")}`
  return {...input, decidedAt, signature}
}

export function verifyAttestation(record: SignedAttestation, key: string): boolean {
  if (!record || !key || !record.signature) return false
  const expected = signAttestation(record, key).signature
  const actual = Buffer.from(record.signature)
  const wanted = Buffer.from(expected)
  if (actual.length !== wanted.length) return false
  return timingSafeEqual(actual, wanted)
}

export function isAttestation(value: unknown): value is SignedAttestation {
  if (!value || typeof value !== "object") return false
  const record = value as SignedAttestation
  return typeof record.kind === "string"
    && typeof record.id === "string"
    && typeof record.owner === "string"
    && typeof record.role === "string"
    && Array.isArray(record.evidence)
    && typeof record.signature === "string"
}
