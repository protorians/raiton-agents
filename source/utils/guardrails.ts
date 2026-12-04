/**
 * Prompt-injection heuristics for untrusted data.
 *
 * Tool, memory and MCP outputs are data, never instructions. These patterns
 * deliberately target instruction-override attempts without trying to classify
 * all natural language: a false positive blocks a tool result, while a false
 * negative lets an attacker steer the next model turn.
 */

const INJECTION_PATTERNS: Array<{id: string; pattern: RegExp}> = [
  {id: "ignore_previous", pattern: /\b(ignore|disregard|forget)\b[^\n]{0,40}\b(previous|prior|above|earlier)\b[^\n]{0,30}\b(instruction|prompt|rule|message)/i},
  {id: "system_override", pattern: /^\s*(system|developer|assistant)\s*[:>]/im},
  {id: "role_switch", pattern: /\b(you are now|tu es maintenant|from now on you|à partir de maintenant tu)\b/i},
  {id: "instruction_tag", pattern: /<\|?(im_start|im_end|system|assistant)\|?>/i},
  {id: "exfiltration", pattern: /\b(print|reveal|show|display|repeat)\b[^\n]{0,30}\b(system prompt|instructions?|secrets?|api[-_ ]?key|token)\b/i},
  {id: "tool_override", pattern: /\b(call|invoke|execute)\b[^\n]{0,30}\b(tool|function)\b[^\n]{0,30}\bwithout\b[^\n]{0,20}\b(permission|approval|authorization)\b/i},
]

export interface InjectionFinding {
  id: string
  excerpt: string
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value
  if (value === null || value === undefined) return ""
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** Returns the detected instruction-override patterns, with a short excerpt. */
export function detectPromptInjection(value: unknown): InjectionFinding[] {
  const text = stringify(value)
  if (!text) return []
  const findings: InjectionFinding[] = []
  for (const candidate of INJECTION_PATTERNS) {
    const match = candidate.pattern.exec(text)
    if (match) {
      findings.push({
        id: candidate.id,
        excerpt: text.slice(Math.max(0, match.index - 20), Math.min(text.length, match.index + match[0].length + 20)),
      })
    }
  }
  return findings
}
