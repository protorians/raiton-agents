import type {JsonValue, SizeLimitCategory, SizeLimitsConfig} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {hashValue} from "./utils/redact.ts"

export interface TruncationResult {
  text: string
  truncated: boolean
  originalLength: number
  hash: string
  category: SizeLimitCategory
}

export interface BoundedJson {
  value: JsonValue
  truncated: boolean
  originalLength: number
  hash: string
  category: SizeLimitCategory
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8")
}

export function assertWithin(value: string, category: SizeLimitCategory, limits: SizeLimitsConfig): void {
  const size = byteLength(value)
  if (size > limits[category]) {
    throw new AgentError(AGENT_ERRORS.CONTEXT_LIMIT_EXCEEDED, {
      category,
      size,
      limit: limits[category],
    })
  }
}

function cut(text: string, limit: number): string {
  const buffer = Buffer.from(text, "utf8")
  return buffer.subarray(0, Math.max(0, limit)).toString("utf8")
}

/**
 * Explicit, hash-traceable truncation (FR-043). The marker carries the hash and
 * original size so an auditor can prove what was dropped.
 */
export function truncateText(value: unknown, category: SizeLimitCategory, limits: SizeLimitsConfig): TruncationResult {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? String(value))
  const originalLength = byteLength(text)
  const hash = hashValue(text)
  const limit = limits[category]
  if (originalLength <= limit) {
    return {text, truncated: false, originalLength, hash, category}
  }
  const marker = `…[tronqué ${hash.slice(0, 12)} ${originalLength}o/${limit}o]`
  const available = Math.max(0, limit - byteLength(marker))
  return {
    text: `${cut(text, available)}${marker}`,
    truncated: true,
    originalLength,
    hash,
    category,
  }
}

export function boundJson(value: unknown, category: SizeLimitCategory, limits: SizeLimitsConfig): BoundedJson {
  const json = (() => {
    try {
      return JSON.stringify(value ?? null)
    } catch {
      return String(value)
    }
  })()
  const bounded = truncateText(json, category, limits)
  if (!bounded.truncated) {
    try {
      return {value: JSON.parse(json) as JsonValue, truncated: false, originalLength: bounded.originalLength, hash: bounded.hash, category}
    } catch {
      return {value: json, truncated: false, originalLength: bounded.originalLength, hash: bounded.hash, category}
    }
  }
  return {
    value: {
      truncated: true,
      category,
      hash: bounded.hash,
      originalLength: bounded.originalLength,
      preview: bounded.text,
    },
    truncated: true,
    originalLength: bounded.originalLength,
    hash: bounded.hash,
    category,
  }
}
