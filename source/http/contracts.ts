import {t} from "raiton/contracts"

export const RunBody = t.object({
  agent: t.string(),
  goal: t.string(),
  input: t.optional(t.any()),
  budget: t.optional(t.any()),
  scopes: t.optional(t.array(t.string())),
})

export const ApproveBody = t.object({
  decision: t.string(),
  reason: t.optional(t.string()),
  decidedBy: t.optional(t.string()),
})

export const CancelBody = t.object({reason: t.optional(t.string())})

export const EvalBody = t.object({
  agent: t.string(),
  scenarios: t.any(),
  gate: t.optional(t.boolean()),
})

export const ReplayBody = t.object({runId: t.string()})

export const View = t.any()
