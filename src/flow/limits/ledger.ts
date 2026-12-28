// What was spent today, attempt by attempt, read from the journals. Nothing here is state of a run.
import { statSync } from "node:fs"
import { hydrate, journalPath } from "../run/journal.ts"
import { readEvents, runIds } from "../run/read.ts"
import type { FlowDef, FlowEvent, Usage } from "../types.ts"
import { configZone, dayStart } from "../time/zone.ts"
import { spentSince } from "./spent.ts"

export type Entry = { flows: string[]; node: string; adapter: string; model?: string; cost?: number; /** When the attempt ended. */ ts?: string }
type Meta = { flows: string[]; adapters: Map<string, string> }
type RunDay = Meta & { models: Map<string, string | undefined>; entries: Entry[] }
export type Day = { since: string; runs: Map<string, RunDay>; /** Models already tried or let through today. */ seen: Set<string> }

export const midnight = (now: Date): string => dayStart(now, configZone()).toISOString()

export const nextMidnight = (now: Date): number => dayStart(now, configZone(), 1).getTime()

/** The name a model without one is remembered by. */
export const modelKey = (adapter: string, model: string | undefined) => model ?? `the default model of ${adapter}`

const unit = (d: Record<string, unknown>) => `${d.node}/${d.visit}/${d.index ?? ""}/${d.attempt}`

export class Ledger {
  private root: string
  private now: () => Date
  private today?: Day
  private metas = new Map<string, Meta>()

  constructor(root: string, now: () => Date = () => new Date()) {
    this.root = root
    this.now = now
  }

  private meta(id: string, first: FlowEvent | undefined): Meta {
    const held = this.metas.get(id)
    if (held) return held
    const data = first && hydrate(this.root, id, first).data as { flow?: string; def?: FlowDef; parent?: { run: string } }
    let above: string[] = []
    if (data?.parent) {
      try { above = this.meta(data.parent.run, readEvents(this.root, data.parent.run)[0]).flows } catch { /* the parent was pruned */ }
    }
    const meta: Meta = {
      flows: [...new Set([...(data?.flow ? [data.flow] : []), ...above])],
      adapters: new Map((data?.def?.nodes ?? []).flatMap((n): [string, string][] => (n.type === "agent" || n.type === "chat" ? [[n.id, n.provider]] : []))),
    }
    if (data?.flow) this.metas.set(id, meta)
    return meta
  }

  /** Every attempt of one run that reported a cost, whenever it ended. */
  runEntries(id: string, events: FlowEvent[]): Entry[] {
    const day: Day = { since: "", runs: new Map(), seen: new Set() }
    this.load(day, id, events)
    return day.runs.get(id)?.entries ?? []
  }

  private load(day: Day, id: string, held?: FlowEvent[]): void {
    try {
      const events = held ?? readEvents(this.root, id)
      const run: RunDay = { ...this.meta(id, events[0]), models: new Map(), entries: [] }
      day.runs.set(id, run)
      for (const event of events) add(day, run, event)
    } catch { /* a broken journal is reported by doctor */ }
  }

  day(): Day {
    const since = midnight(this.now())
    if (this.today?.since === since) return this.today
    const day: Day = { since, runs: new Map(), seen: new Set() }
    for (const id of runIds(this.root)) {
      // A journal not written since midnight has nothing of today.
      try { if (statSync(journalPath(this.root, id)).mtime.toISOString() < since) continue } catch { continue }
      this.load(day, id)
    }
    return this.today = day
  }

  /** Called for every event the engine appends, so the day needs no second read. */
  note(id: string, event: FlowEvent): void {
    const day = this.today
    if (!day || !["attempt_started", "attempt_finished", "attempt_spent", "node_interrupted", "run_resumed"].includes(event.type)) return
    const run = day.runs.get(id)
    if (run) add(day, run, event)
    else this.load(day, id)
  }

  entries(): Entry[] {
    const day = this.day()
    return [...[...day.runs.values()].flatMap((run) => run.entries), ...spentSince(this.root, day.since)]
  }
}

function add(day: Day, run: RunDay, event: FlowEvent): void {
  const d = event.data as { node?: string; model?: string; usage?: Usage; status?: string; day?: { allow?: string[] } }
  const adapter = d.node === undefined ? undefined : run.adapters.get(d.node)
  if (event.type === "attempt_started") {
    if (adapter === undefined) return
    run.models.set(unit(event.data), d.model)
    if (event.ts >= day.since) day.seen.add(modelKey(adapter, d.model))
  } else if (event.ts < day.since) return
  else if (event.type === "run_resumed") {
    for (const model of d.day?.allow ?? []) day.seen.add(model)
  } else if (["attempt_finished", "attempt_spent", "node_interrupted"].includes(event.type) && adapter !== undefined) {
    // An attempt that failed before any call reports nothing and spent nothing.
    if (d.status !== "succeeded" && !d.usage) return
    run.entries.push({ flows: run.flows, node: d.node!, adapter, model: d.model ?? run.models.get(unit(event.data)), cost: d.usage?.cost_usd, ts: event.ts })
  }
}
