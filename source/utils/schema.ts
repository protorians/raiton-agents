export interface SchemaValidation {
  valid: boolean
  errors: Array<{path: string; message: string}>
}

const MAX_DEPTH = 32

function typeOf(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return typeof value
}

function matchesType(value: unknown, expected: string): boolean {
  switch (expected) {
    case "integer":
      return typeof value === "number" && Number.isInteger(value)
    case "number":
      return typeof value === "number" && Number.isFinite(value)
    case "object":
      return typeOf(value) === "object"
    case "null":
      return value === null
    default:
      return typeOf(value) === expected
  }
}

/**
 * Minimal, dependency-free JSON Schema validator for tool boundaries.
 * Unsupported keywords are ignored rather than silently accepting invalid
 * values: the runtime only needs deterministic, fail-closed argument checks.
 */
export function validateSchema(schema: Record<string, any> | undefined, value: unknown, path = "$", depth = 0): SchemaValidation {
  const errors: SchemaValidation["errors"] = []
  if (!schema) return {valid: true, errors}
  if (depth > MAX_DEPTH) {
    return {valid: false, errors: [{path, message: "Schéma trop profond"}]}
  }

  if (schema.type !== undefined) {
    const expected = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!expected.some((type: string) => matchesType(value, type))) {
      errors.push({path, message: `Type attendu: ${expected.join(" | ")}`})
      return {valid: false, errors}
    }
  }

  if (schema.enum !== undefined && !schema.enum.some((item: unknown) => JSON.stringify(item) === JSON.stringify(value))) {
    errors.push({path, message: "Valeur hors énumération"})
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({path, message: `Longueur minimale: ${schema.minLength}`})
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push({path, message: `Longueur maximale: ${schema.maxLength}`})
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) errors.push({path, message: "Motif invalide"})
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({path, message: `Minimum: ${schema.minimum}`})
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({path, message: `Maximum: ${schema.maximum}`})
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({path, message: `Éléments minimaux: ${schema.minItems}`})
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({path, message: `Éléments maximaux: ${schema.maxItems}`})
    if (schema.items) {
      value.forEach((item, index) => {
        errors.push(...validateSchema(schema.items, item, `${path}[${index}]`, depth + 1).errors)
      })
    }
  }

  if (value && typeOf(value) === "object") {
    const record = value as Record<string, unknown>
    const required: string[] = Array.isArray(schema.required) ? schema.required : []
    for (const key of required) {
      if (!(key in record)) errors.push({path: `${path}.${key}`, message: "Champ requis"})
    }
    const properties: Record<string, any> = schema.properties ?? {}
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (key in record) {
        errors.push(...validateSchema(propertySchema, record[key], `${path}.${key}`, depth + 1).errors)
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) {
        if (!(key in properties)) errors.push({path: `${path}.${key}`, message: "Propriété non autorisée"})
      }
    }
  }

  return {valid: errors.length === 0, errors}
}
