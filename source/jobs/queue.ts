import "reflect-metadata"
import {Processor} from "raiton/queues"
import {Hookable} from "raiton/framework"
import {AgentRuntime} from "../kernel.ts"

/**
 * Optional Raiton queue worker for the durable outbox. The queue only triggers
 * the same idempotent service used by the CLI and the kernel; it never owns a
 * second business path.
 */
@Hookable()
@Processor("raiton-agents", {concurrency: 1})
export class AgentOutboxProcessor {
  async retry(): Promise<{retried: number; deadLetters: number}> {
    const kernel = AgentRuntime.current
    if (!kernel) return {retried: 0, deadLetters: 0}
    const retried = await kernel.outbox.retryFailed()
    const deadLetters = (await kernel.outbox.deadLetters()).length
    return {retried, deadLetters}
  }

  async cleanup(): Promise<{removed: number}> {
    const kernel = AgentRuntime.current
    if (!kernel) return {removed: 0}
    return {removed: await kernel.outbox.cleanupDispatched()}
  }
}
