import {defineEvent, t} from "raiton/contracts"
import {EventBus} from "raiton/core"
import type {AgentEventMetadata} from "./types.ts"
import type {OutboxService} from "./jobs.ts"

const envelope = {
  eventId: t.string(),
  occurredAt: t.string(),
  tenantId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

export const AgentStarted = defineEvent({
  name: "agent.started",
  version: 1,
  payload: t.object({...envelope, capabilities: t.array(t.string()), adapter: t.string(), contractVersion: t.string()}),
})

export const AgentDefined = defineEvent({
  name: "agent.defined",
  version: 1,
  payload: t.object({...envelope, agentId: t.string(), name: t.string(), version: t.number(), status: t.string()}),
})

export const AgentPublished = defineEvent({
  name: "agent.published",
  version: 1,
  payload: t.object({...envelope, agentId: t.string(), name: t.string(), version: t.number()}),
})

export const AgentContextRejected = defineEvent({
  name: "agent.context.rejected",
  version: 1,
  payload: t.object({...envelope, surface: t.string(), fields: t.array(t.string()), code: t.string()}),
})

export const AgentRunStarted = defineEvent({
  name: "agent.run.started",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), agentId: t.string(), agentVersion: t.number()}),
})

export const AgentStepRecorded = defineEvent({
  name: "agent.step.recorded",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), stepId: t.string(), index: t.number(), type: t.string()}),
})

export const AgentToolInvoked = defineEvent({
  name: "agent.tool.invoked",
  version: 1,
  payload: t.object({
    ...envelope,
    runId: t.string(),
    toolName: t.string(),
    status: t.string(),
    decision: t.string(),
    durationMs: t.number(),
  }),
})

export const AgentApprovalRequested = defineEvent({
  name: "agent.approval.requested",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), approvalId: t.string(), toolName: t.string(), expiresAt: t.string()}),
})

export const AgentApprovalDecided = defineEvent({
  name: "agent.approval.decided",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), approvalId: t.string(), decision: t.string(), decidedBy: t.optional(t.string())}),
})

export const AgentRunCompleted = defineEvent({
  name: "agent.run.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    runId: t.string(),
    agentId: t.string(),
    status: t.string(),
    tokens: t.number(),
    cost: t.number(),
    durationMs: t.number(),
  }),
})

export const AgentRunFailed = defineEvent({
  name: "agent.run.failed",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), code: t.string(), status: t.string()}),
})

export const AgentTraceRecorded = defineEvent({
  name: "agent.trace.recorded",
  version: 1,
  payload: t.object({...envelope, runId: t.string(), traceId: t.string(), steps: t.number(), redacted: t.boolean()}),
})

export const AgentEvalCompleted = defineEvent({
  name: "agent.eval.completed",
  version: 1,
  payload: t.object({...envelope, agentId: t.string(), evalId: t.string(), status: t.string(), score: t.number()}),
})

export const AgentHandoffCompleted = defineEvent({
  name: "agent.handoff.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    parentRunId: t.string(),
    childRunId: t.string(),
    target: t.string(),
    depth: t.number(),
    status: t.string(),
    failureOwner: t.string(),
  }),
})

export const AgentHandoffFailed = defineEvent({
  name: "agent.handoff.failed",
  version: 1,
  payload: t.object({
    ...envelope,
    parentRunId: t.string(),
    childRunId: t.string(),
    target: t.string(),
    depth: t.number(),
    status: t.string(),
    failureOwner: t.string(),
  }),
})

export const AgentDelegationIssued = defineEvent({
  name: "agent.delegation.issued",
  version: 1,
  payload: t.object({
    ...envelope,
    jti: t.string(),
    subjectId: t.string(),
    audience: t.string(),
    scopes: t.array(t.string()),
    expiresAt: t.string(),
  }),
})

export const AgentDelegationRevoked = defineEvent({
  name: "agent.delegation.revoked",
  version: 1,
  payload: t.object({...envelope, jti: t.string(), subjectId: t.string()}),
})

export const AgentMcpDiscovered = defineEvent({
  name: "agent.mcp.discovered",
  version: 1,
  payload: t.object({...envelope, server: t.string(), tools: t.number()}),
})

export const AgentMcpInvoked = defineEvent({
  name: "agent.mcp.invoked",
  version: 1,
  payload: t.object({...envelope, server: t.string(), tool: t.string(), status: t.string()}),
})

export const AGENT_EVENTS = {
  AgentStarted,
  AgentDefined,
  AgentPublished,
  AgentContextRejected,
  AgentRunStarted,
  AgentStepRecorded,
  AgentToolInvoked,
  AgentApprovalRequested,
  AgentApprovalDecided,
  AgentRunCompleted,
  AgentRunFailed,
  AgentTraceRecorded,
  AgentEvalCompleted,
  AgentHandoffCompleted,
  AgentHandoffFailed,
  AgentDelegationIssued,
  AgentDelegationRevoked,
  AgentMcpDiscovered,
  AgentMcpInvoked,
}

export interface AgentLifecycleEvent {
  name: string
  payload: Record<string, unknown>
}

/**
 * Thin facade over the Raiton EventBus. It never owns a second bus and never
 * places a secret in an event payload.
 */
export class AgentEventPublisher {
  public readonly failures: Array<{event: string; message: string}> = []
  private readonly listeners = new Set<(event: AgentLifecycleEvent) => void>()
  private readonly outbox?: OutboxService

  constructor(options: {outbox?: OutboxService} = {}) {
    this.outbox = options.outbox
  }

  onEvent(listener: (event: AgentLifecycleEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async publish(event: {name: string; version: number}, payload: Record<string, unknown>, metadata: AgentEventMetadata = {}): Promise<boolean> {
    const envelope = {
      eventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      ...(metadata.tenantId ? {tenantId: metadata.tenantId} : {}),
      ...(metadata.actorId ? {actorId: metadata.actorId} : {}),
      ...(metadata.correlationId ? {correlationId: metadata.correlationId} : {}),
      ...payload,
    }
    let outboxId: string | null = null
    if (this.outbox) {
      try {
        const record = await this.outbox.enqueue(
          `event:${event.name}`,
          envelope as any,
          {
            deduplicationKey: `event:${envelope.eventId}`,
            tenantId: metadata.tenantId ?? null,
            correlationId: metadata.correlationId ?? null,
          },
        )
        outboxId = record.id
      } catch (error: any) {
        this.failures.push({event: `${event.name}@${event.version}:outbox`, message: String(error?.message ?? error)})
      }
    }
    for (const listener of this.listeners) {
      try {
        listener({name: event.name, payload: envelope})
      } catch {
        // A local listener never breaks a run.
      }
    }
    try {
      await EventBus.current.publish(event as any, envelope as any, metadata.correlationId ? {correlationId: metadata.correlationId} : {})
      if (outboxId && this.outbox) {
        await this.outbox.markDispatched(outboxId).catch(() => undefined)
      }
      return true
    } catch (error: any) {
      this.failures.push({event: `${event.name}@${event.version}`, message: String(error?.message ?? error)})
      if (outboxId && this.outbox) {
        await this.outbox.markFailed(outboxId, error).catch(() => undefined)
      }
      return false
    }
  }
}
