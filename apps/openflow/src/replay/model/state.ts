// The run as it was after any event. Checkpoints keep a drag across a long journal smooth.
import { applyEvent, createFold, type Fold, type NodeMeta, type Unit } from "../../../../../src/flow/run/fold.ts"
import type { Attempt, FlowEvent, NodeState, RunState } from "../../../../../src/flow/types.ts"

const EVERY = 200

/** Copies what `applyEvent` changes in place and shares the rest (definition, outputs, finished attempts). */
export function cloneFold(fold: Fold): Fold {
  const copies = new Map<Attempt, Attempt>()
  const nodes: Record<string, NodeMeta> = {}
  for (const [id, meta] of Object.entries(fold.nodes)) {
    const units: Record<string, Unit> = {}
    for (const [key, unit] of Object.entries(meta.units)) {
      const copy = (units[key] = { ...unit })
      if (unit.attempt) copies.set(unit.attempt, (copy.attempt = { ...unit.attempt }))
    }
    nodes[id] = { ...meta, units, sessions: { ...meta.sessions }, worktrees: { ...meta.worktrees } }
  }
  const states: Record<string, NodeState> = {}
  for (const [id, node] of Object.entries(fold.run.nodes)) {
    const copy = (states[id] = { ...node, attempts: copies.size ? node.attempts.map((a) => copies.get(a) ?? a) : node.attempts.slice(), children: node.children.slice() })
    if (node.items) copy.items = { ...node.items }
  }
  const edges: RunState["edges"] = {}
  for (const [id, edge] of Object.entries(fold.run.edges)) edges[id] = { ...edge }
  return { ...fold, run: { ...fold.run, nodes: states, edges, usage: { ...fold.run.usage } }, nodes, forced: fold.forced.slice() }
}

export class Replayer {
  events: FlowEvent[] = []
  /** `marks[k]` is the fold after event `k * EVERY`. */
  private marks: Fold[] = []

  constructor(events: FlowEvent[] = []) {
    this.append(events)
  }

  /** Takes the events that are newer than the ones held. */
  append(more: FlowEvent[]) {
    const last = this.events.length ? this.events[this.events.length - 1]!.seq : -Infinity
    const fresh = more.filter((e) => e.seq > last)
    if (fresh.length) this.events = this.events.concat(fresh)
  }

  private fold(position: number): Fold {
    const events = this.events
    const first = events[0]
    if (!first || first.type !== "run_created") throw new Error("a journal starts with run_created")
    if (!this.marks.length) this.marks.push(createFold(first, ""))
    while (this.marks.length * EVERY <= position) {
      const next = cloneFold(this.marks[this.marks.length - 1]!)
      const from = (this.marks.length - 1) * EVERY
      for (let i = from + 1; i <= from + EVERY; i++) applyEvent(next, events[i]!)
      this.marks.push(next)
    }
    const k = Math.floor(position / EVERY)
    const fold = cloneFold(this.marks[k]!)
    for (let i = k * EVERY + 1; i <= position; i++) applyEvent(fold, events[i]!)
    return fold
  }

  /** The state after the event at `position`, counted from 0 and held inside the list. */
  stateAt(position: number): RunState {
    const at = Math.max(0, Math.min(this.events.length - 1, Math.floor(position)))
    return this.fold(at).run
  }
}

const cache = new WeakMap<FlowEvent[], Replayer>()

export function stateAt(events: FlowEvent[], position: number): RunState {
  let held = cache.get(events)
  if (!held) cache.set(events, (held = new Replayer(events)))
  return held.stateAt(position)
}
