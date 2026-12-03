import {createHash} from "node:crypto"

const SECRET_KEY = /(secret|token|password|passwd|api[-_]?key|authorization|credential|private[-_]?key)/i
const SENSITIVE_VALUE = /(bearer\s+[a-z0-9._~+/=-]+|sk-[a-z0-9._-]{6,})/gi

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`
}

export function hashValue(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex")
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 16) return "[profondeur dépassée]"
  if (typeof value === "string") return value.replace(SENSITIVE_VALUE, "[masqué]")
  if (Array.isArray(value)) return value.map(item => redactValue(item, depth + 1))
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SECRET_KEY.test(key) ? "[masqué]" : redactValue(item, depth + 1)
    }
    return output
  }
  return value
}

export function hasSecret(value: unknown, depth = 0): boolean {
  if (depth > 16) return true
  if (typeof value === "string") {
    SENSITIVE_VALUE.lastIndex = 0
    return SENSITIVE_VALUE.test(value)
  }
  if (Array.isArray(value)) return value.some(item => hasSecret(item, depth + 1))
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).some(([key, item]) => SECRET_KEY.test(key) || hasSecret(item, depth + 1))
  }
  return false
}
