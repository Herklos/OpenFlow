// What the agent of a step used, from the journal. Pure: names come from the record and are only shown as text.
import type { FlowEvent } from "../../../../../src/flow/types.ts"

export type Call = { seq: number; at: string; index?: number; connection: string; tool: string; ok: boolean }

/** The calls of one visit, up to the moment shown. */
export function callsOf(events: FlowEvent[], node: string, visit: number, at: number | null): Call[] {
  return events.flatMap((event): Call[] => {
    const d = event.data as { node?: string; visit?: number; index?: number; connection?: string; tool?: string; ok?: boolean }
    if (event.type !== "tool_called" || d.node !== node || d.visit !== visit || (at !== null && Date.parse(event.ts) > at)) return []
    return [{ seq: event.seq, at: event.ts, index: d.index, connection: d.connection ?? "", tool: d.tool ?? "", ok: d.ok === true }]
  })
}
