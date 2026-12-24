import type { FlowEvent } from "../../../../src/flow/types.ts"
import { statusLook } from "./status.ts"

export type TimelineItem = { seq: number; ts: string; node?: string; text: string }

const str = (v: unknown): string => (typeof v === "string" ? v : "")
const lower = (v: unknown): string => statusLook(str(v)).label.toLowerCase()

/** One journal event as a sentence. Values are data and are only ever shown as text. */
export function describeEvent(event: FlowEvent): TimelineItem {
  const d = event.data
  const node = str(d.node) || undefined
  const item = d.index === undefined ? "" : `, item ${Number(d.index) + 1}`
  const who = node ? `${node}${item}` : "Run"
  const error = (d.error as { message?: unknown } | undefined)?.message
  const why = typeof error === "string" ? `: ${error}` : ""
  const texts: Record<string, () => string> = {
    run_created: () => `Run created for ${str(d.flow)}`,
    run_started: () => "Run started",
    run_paused: () => "Run paused",
    run_resumed: () => "Run resumed",
    run_finished: () => `Run ${lower(d.status)}${why}`,
    run_retried: () => (node ? `Retried from ${node}` : "Run retried"),
    node_started: () => `${who} started${Number(d.visit) > 1 ? `, visit ${d.visit}` : ""}`,
    attempt_started: () => `${who}: attempt ${d.attempt} started`,
    attempt_finished: () => `${who}: attempt ${d.attempt} ${lower(d.status)}${why}`,
    node_waiting: () => (d.until ? `${who} waits until ${str(d.until)}` : `${who} waits for a person`),
    node_decided: () => `${who}: ${str(d.by) || "someone"} chose ${str(d.choice)}${d.note ? `, "${str(d.note)}"` : ""}`,
    child_started: () => `${who} started run ${str(d.run)}`,
    node_finished: () => `${who} ${lower(d.status)}${why}`,
    node_skipped: () => `${who} skipped`,
    node_interrupted: () => `${who} was interrupted`,
    edges_resolved: () => {
      const loop = d.loop as { edge?: unknown } | undefined
      if (loop) return `${who} sent the run back (${str(loop.edge)})`
      const taken = Object.entries((d.edges ?? {}) as Record<string, string>).filter(([, s]) => s === "taken").map(([id]) => id)
      return taken.length ? `${who} continued along ${taken.join(", ")}` : `${who}: no edge taken`
    },
  }
  return { seq: event.seq, ts: event.ts, node, text: Object.hasOwn(texts, event.type) ? texts[event.type]!() : event.type }
}

/** Appends new events, keeping order and dropping repeats. */
export function mergeEvents(have: FlowEvent[], more: FlowEvent[]): FlowEvent[] {
  const last = have.length ? have[have.length - 1]!.seq : -1
  const fresh = more.filter((e) => e.seq > last)
  return fresh.length ? [...have, ...fresh] : have
}

export const LOG_KEEP = 64 * 1024

/** Keeps the tail of a growing log. */
export function appendLog(have: string, more: string, keep = LOG_KEEP): string {
  const all = have + more
  return all.length > keep ? all.slice(all.length - keep) : all
}
