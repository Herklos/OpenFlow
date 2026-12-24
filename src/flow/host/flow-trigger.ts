// `type: flow` triggers: which ended runs start which flow.
import { createHash } from "node:crypto"
import { evaluate, renderTemplate } from "../def/index.ts"
import { TERMINAL } from "../run/fold.ts"
import type { FlowTrigger, Json, RunState } from "../types.ts"

export const MAX_DEPTH = 8

const ends = (on: FlowTrigger["on"], status: string) => (on === "finished" ? TERMINAL.has(status) : status === on)

/** The same source run and trigger always give the same id, so starting twice is harmless. */
export function triggeredId(at: string, ...from: unknown[]): string {
  const stamp = at.replace(/[-:]/g, "")
  return `r-${stamp.slice(0, 8)}-${stamp.slice(9, 15)}-${createHash("sha256").update(JSON.stringify(from)).digest("hex").slice(0, 8)}`
}

export const renderInputs = (inputs: Record<string, Json>, scope: Record<string, unknown>): Record<string, Json> =>
  Object.fromEntries(Object.entries(inputs).map(([name, value]) => [name, renderTemplate(value, scope)]))

export type Match = { inputs: Record<string, Json>; cause: NonNullable<RunState["cause"]> } | { refused: string }

/** Undefined when this run is none of the trigger's business. `since` is when the trigger was first seen. */
export function matchRun(trigger: FlowTrigger, since: string, run: RunState): Match | undefined {
  if (run.parent || !run.ended_at || run.ended_at < since) return
  if (!trigger.flows.includes(run.flow) || !ends(trigger.on, run.status)) return
  const scope = { run: { id: run.id, flow: run.flow, status: run.status, inputs: run.inputs, outputs: run.outputs ?? null, error: run.error ?? null } }
  try {
    if (trigger.when !== undefined && !evaluate(trigger.when, scope)) return
    const depth = (run.cause?.depth ?? 0) + 1
    if (depth > MAX_DEPTH) return { refused: `refused after ${run.id}: more than ${MAX_DEPTH} flow triggers in a chain` }
    return { inputs: renderInputs(trigger.inputs, scope), cause: { run: run.id, depth } }
  } catch (e) {
    return { refused: `after ${run.id}: ${(e as Error).message}` }
  }
}
