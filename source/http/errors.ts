import {ThrowableResponse} from "raiton/framework"

export interface AgentHttpPayload {
  error: true
  code: string
  status: number
  statusCode: number
  message: string
  retryable: boolean
  remediation?: string
  docsUrl?: string
  details?: Record<string, unknown>
}

export class AgentHttpError extends ThrowableResponse {
  constructor(public readonly payload: AgentHttpPayload) {
    super(payload as any, payload.status as any)
  }

  render(): any {
    return this.payload
  }
}

export function agentHttpError(code: string, status: number, message: string, extra: Partial<AgentHttpPayload> = {}): AgentHttpError {
  return new AgentHttpError({
    error: true,
    code,
    status,
    statusCode: status,
    message,
    retryable: false,
    ...extra,
  })
}
