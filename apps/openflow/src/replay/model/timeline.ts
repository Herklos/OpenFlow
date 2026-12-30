// The journal of a run as lanes, bars and markers. The engine's own fold says what happened; this only reads it.
import { cutByCap } from "../../screens/model/waits.ts"
import { applyEvent, createFold, unitKey, type Unit } from "../../../../../src/flow/run/fold.ts"
import type { Attempt, FlowEvent } from "../../../../../src/flow/types.ts"

export type Bar = {
  kind: "attempt" | "wait"
  /** The attempt's final status; for a wait, "waiting" while open and "succeeded" once over. */
  status: Attempt["status"] | "waiting"
  start: number
  end: number
  open: boolean
  visit: number
  index?: number
  attempt: number
  /** Sub-row in the lane, so items that run side by side do not cover each other. */
  row: number
}
export type Marker = {
  kind: "decision" | "loop" | "failure"
  at: number
  node: string
  /** A loop's target. */
  to?: string
  event: number
}
export type Lane = { node: string; title: string; rows: number; bars: Bar[] }
export type Timeline = {
  start: number
  /** The last event, or now while the run goes on. */
  end: number
  going: boolean
  /** Event times in ms, never decreasing. */
  times: number[]
  /** Whether something was working between event i and the next. */
  working: boolean[]
  lanes: Lane[]
  markers: Marker[]
}

export const MAX_ROWS = 4

const waiting = (u: Unit) => !!u.request || (u.state === "running" && (!!u.until || !!u.awaits || !!u.childWaiting))

/** Undefined until the list starts with `run_created`. */
export function buildTimeline(events: FlowEvent[], now = Date.now()): Timeline | undefined {
  const first = events[0]
  if (!first || first.type !== "run_created") return
  const fold = createFold(first, "")
  const titles = new Map(fold.run.def.nodes.map((n) => [n.id, n.title || n.id]))
  const lanes = new Map<string, Lane>()
  const markers: Marker[] = []
  const times: number[] = []
  const working: boolean[] = []
  let running: { bar: Bar; attempt: Attempt }[] = []
  let waits: { bar: Bar; node: string; key: string; attempt: Attempt }[] = []
  let clock = Date.parse(first.ts) || 0

  events.forEach((event, i) => {
    clock = Math.max(clock, Date.parse(event.ts) || clock)
    times.push(clock)
    if (i > 0) applyEvent(fold, event)
    const d = event.data as any
    const id = typeof d.node === "string" ? d.node : ""
    const node = Object.hasOwn(fold.run.nodes, id) ? fold.run.nodes[id] : undefined
    const unit = node ? fold.nodes[id]!.units[unitKey(d.index)] : undefined

    if (event.type === "node_started" && node && !lanes.has(id)) lanes.set(id, { node: id, title: titles.get(id) ?? id, rows: 1, bars: [] })
    const lane = lanes.get(id)
    if (event.type === "attempt_started" && lane && unit?.attempt) {
      const bar: Bar = { kind: "attempt", status: "running", start: clock, end: clock, open: true, visit: d.visit, index: d.index, attempt: d.attempt, row: 0 }
      lane.bars.push(bar)
      running.push({ bar, attempt: unit.attempt })
    }
    if (event.type === "node_waiting" && lane && unit?.attempt && waiting(unit)) {
      const key = unitKey(d.index)
      if (!waits.some((w) => w.node === id && w.key === key && w.attempt === unit.attempt)) {
        const bar: Bar = { kind: "wait", status: "waiting", start: clock, end: clock, open: true, visit: d.visit, index: d.index, attempt: unit.attempts, row: 0 }
        lane.bars.push(bar)
        waits.push({ bar, node: id, key, attempt: unit.attempt })
      }
    }

    if (event.type === "node_decided" && node) markers.push({ kind: "decision", at: clock, node: id, event: i })
    if (event.type === "attempt_finished" && d.status === "failed" && !cutByCap(d.error?.code) && node) markers.push({ kind: "failure", at: clock, node: id, event: i })
    if (event.type === "node_interrupted" && node) markers.push({ kind: "failure", at: clock, node: id, event: i })
    if (event.type === "node_finished" && d.status === "failed" && node && !markers.some((m) => m.kind === "failure" && m.node === id && m.at >= (lane?.bars.at(-1)?.start ?? clock))) {
      markers.push({ kind: "failure", at: clock, node: id, event: i })
    }
    if (event.type === "edges_resolved" && node) {
      const to = d.loop ? fold.run.def.edges.find((e) => e.id === d.loop.edge)?.to : undefined
      if (to) markers.push({ kind: "loop", at: clock, node: id, to, event: i })
      if (d.exhausted) markers.push({ kind: "failure", at: clock, node: id, event: i })
    }

    running = running.filter(({ bar, attempt }) => {
      if (attempt.status === "running") return true
      Object.assign(bar, { status: attempt.status, end: clock, open: false })
      return false
    })
    waits = waits.filter(({ bar, node: name, key, attempt }) => {
      const meta = fold.nodes[name]!
      const u = meta.units[key]
      if (meta.active && u && u.attempt === attempt && waiting(u)) return true
      Object.assign(bar, { status: "succeeded", end: clock, open: false })
      return false
    })
    working.push(Object.values(fold.nodes).some((meta) => meta.active && Object.values(meta.units).some((u) => u.state === "running" && u.attempt?.status === "running" && !waiting(u))))
  })

  // A host that died wrote nothing while it was gone.
  for (let i = 1; i < events.length; i++) if (events[i]!.type === "node_interrupted") working[i - 1] = false

  const going = !fold.run.ended_at
  const end = going ? Math.max(clock, now) : clock
  for (const { bar } of [...running, ...waits]) bar.end = end
  for (const lane of lanes.values()) lane.rows = pack(lane.bars, end)
  return { start: times[0]!, end, going, times, working, lanes: [...lanes.values()], markers }
}

/** Gives each attempt the first free row; its wait takes the same one. */
function pack(bars: Bar[], end: number): number {
  const free: number[] = []
  const rows = new Map<string, number>()
  const key = (b: Bar) => `${b.visit}.${b.index ?? ""}.${b.attempt}`
  for (const bar of bars) {
    if (bar.kind !== "attempt") continue
    let row = free.findIndex((until) => until <= bar.start)
    if (row < 0) row = Math.min(free.length, MAX_ROWS - 1)
    free[row] = bar.open ? end + 1 : bar.end
    bar.row = row
    rows.set(key(bar), row)
  }
  for (const bar of bars) if (bar.kind === "wait") bar.row = rows.get(key(bar)) ?? 0
  return Math.max(1, free.length)
}

/** The last event at or before `time`. */
export function eventAt(times: number[], time: number): number {
  let lo = 0
  let hi = times.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (times[mid]! <= time) lo = mid
    else hi = mid - 1
  }
  return lo
}
