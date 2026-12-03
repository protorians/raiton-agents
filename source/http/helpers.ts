import type {AgentContext} from "../types.ts"
import {isAgentError} from "../errors.ts"
import {agentHttpError} from "./errors.ts"

export async function run<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (isAgentError(error)) {
      throw agentHttpError(error.code, error.status, error.message, {
        retryable: error.retryable,
        remediation: error.remediation,
        docsUrl: error.docsUrl,
        ...(error.details ? {details: error.details} : {}),
      })
    }
    throw error
  }
}

function header(context: any, name: string): string | undefined {
  const headers = context?.req?.headers
  if (!headers) return undefined
  if (typeof headers.get === "function") return headers.get(name) ?? undefined
  return headers[name] ?? headers[name.toLowerCase()] ?? undefined
}

/** Tenant and principal are resolved from auth state, never from the body. */
export function requestContext(context: any): AgentContext {
  const principal = context?.state?.authResult?.principal
    ?? context?.state?.auth?.result?.principal
    ?? context?.state?.principal
    ?? null
  const tenantId = principal?.attributes?.tenantId
    ?? principal?.attributes?.organizationId
    ?? context?.state?.tenantId
    ?? null
  return {
    tenantId,
    principalId: principal?.id ?? null,
    actorId: principal?.id ?? null,
    scopes: principal?.scopes ?? [],
    correlationId: context?.state?.requestId,
  }
}

export function idempotencyKey(context: any): string | undefined {
  return header(context, "idempotency-key")
}
