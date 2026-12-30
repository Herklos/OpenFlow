import type { Json, FlowEvent } from "../../../../src/flow/types.ts"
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
  const by = d.by ? ` by ${str(d.by)}` : ""
  const texts: Record<string, () => string> = {
    run_created: () => `Run created for ${str(d.flow)}`,
    run_started: () => "Run started",
    run_held: () => (d.why === "runs" ? "Run waits for its turn" : `Run waits behind run ${str(d.by)}`),
    node_held: () => `${who} waits to start`,
    run_paused: () => `Run paused${by}`,
    run_resumed: () => `Run resumed${by}`,
    run_finished: () => `Run ${lower(d.status)}${why}`,
    run_retried: () => `${node ? `Retried from ${node}` : "Run retried"}${by}`,
    node_started: () => `${who} started${Number(d.visit) > 1 ? `, visit ${d.visit}` : ""}`,
    attempt_started: () => `${who}: attempt ${d.attempt} started`,
    attempt_finished: () => `${who}: attempt ${d.attempt} ${lower(d.status)}${why}`,
    node_waiting: () => (d.awaits ? `${who} waits for ${str(d.awaits)}` : d.problem ? `${who} cannot look for what it waits for: ${str(d.problem)}` : d.problem === null ? `${who} can look for what it waits for again` : d.until ? `${who} waits until ${str(d.until)}` : `${who} waits for a person`),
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

const lines = (text: string): string[] => text.split("\n").map((line) => line.replace(/^\[text\] /, "").trim()).filter(Boolean)

/** Whether a node's log holds anything its output does not already show. */
export function logAdds(log: string, output: Json): boolean {
  const have = lines(log)
  if (!have.length) return false
  const map = output && typeof output === "object" && !Array.isArray(output) ? output : {}
  const texts = typeof output === "string" ? [output] : [map.stdout, map.stderr, map.text].filter((part): part is string => typeof part === "string")
  if (!texts.length) {
    try { return JSON.stringify(JSON.parse(log.trim())) !== JSON.stringify(output) } catch { return true }
  }
  const left = new Map<string, number>()
  for (const line of texts.flatMap(lines)) left.set(line, (left.get(line) ?? 0) + 1)
  return have.some((line) => {
    const count = left.get(line) ?? 0
    left.set(line, count - 1)
    return count < 1
  })
}
