// Decides the next step from the folded state alone. It changes nothing: the engine journals, then acts.
import { chatOf } from "../talk/transcript.ts"
import { asksModel, type Talker } from "../talk/node.ts"
import { forwardIn, out, startNodes } from "../def/index.ts"
import type { FlowNode, FlowsConfig, HeldWhy, NodeError, RunState } from "../types.ts"
import { isPicker, isProposing, settled as proposed, totalUnits, variant } from "./proposals/units.ts"
import { duePlan } from "./state/due.ts"
import { heldKey } from "./state/held.ts"
import { TERMINAL, unitKey, type Fold, type NodeMeta, type Unit } from "./fold.ts"

export type Action =
  | { t: "run_start" }
  | { t: "hold"; by: string }
  | { t: "queued"; of: string }
  | { t: "held"; node: string; index?: number; why: HeldWhy; of: string }
  | { t: "finish"; status: "succeeded" | "failed"; error?: NonNullable<RunState["error"]> }
  | { t: "resolve"; node: string }
  | { t: "node_done"; node: string }
  | { t: "skip"; node: string }
  | { t: "start_node"; node: string }
  | { t: "start_unit"; node: string; index?: number }
  | { t: "fail_unit"; node: string; index?: number; error: NodeError }
  | { t: "ask"; node: string; index?: number }
  | { t: "chat_wait"; node: string; index?: number }
  | { t: "wait_done"; node: string; index?: number }
  | { t: "expire"; node: string; index?: number }
  | { t: "remind"; node: string; index?: number }
  | { t: "child_missing"; node: string; index?: number }
  | { t: "child_done"; node: string; index?: number; child: RunState }
  | { t: "child_waiting"; node: string; index?: number; waiting: boolean }

export type World = {
  now: number
  config: FlowsConfig
  /** Top-level runs that hold a run slot: started, and neither waiting nor paused. */
  activeRuns: number
  /** Script and agent attempts running now, everywhere and in this run. */
  executing: number
  executingHere: number
  child(id: string): RunState | undefined
  /** The run with the same `one_at_a_time` value that this one, not started, waits for. */
  holder?(): string | undefined
  /** A daily cap leaves no room for this agent node until a running attempt ends. */
  waits?(node: Talker): string | undefined
  /** No due date or reminder acts by itself (`openflow test`). */
  holdDue?: boolean
}

export type Plan = { action?: Action; wake?: number; blocked: boolean }

export const executes = (node: FlowNode) => asksModel(node) || node.type === "script" || node.type === "http" || node.type === "tool"

/** Nodes whose interrupted attempt is not simply made again. */
const careful = (node: FlowNode) => executes(node) || node.type === "set" || node.type === "flow"
/** A write that had left is never sent again by itself, whatever the node says. */
const interrupted = (node: FlowNode, unit: Unit) => (node.on_interrupt === "rerun" && (unit.sent || cutTooOften(node, unit)) ? "ask" : node.on_interrupt)

/** A step that brings the computer down would do so for ever, and be paid for each time. */
const CUTS = 3
const cutTooOften = (node: FlowNode, unit: Unit) => executes(node) && (unit.cuts ?? 0) >= CUTS

const spent = (node: FlowNode, unit: Unit) => unit.state === "failed" && (unit.failures > node.retry.max || unit.error?.retryable === false)

/** A conversation is never given up: after the retries it goes back to the person. */
export const exhaustedUnit = (node: FlowNode, unit: Unit) => node.type !== "chat" && spent(node, unit)

const gaveUp = (node: FlowNode, unit: Unit | undefined) => !!unit && exhaustedUnit(node, unit)

/** Items of a for_each node that will not be started any more: after a failure with `stop`, or behind a failed need. */
export function unreachableItems(node: FlowNode, meta: NodeMeta): Set<number> {
  const out = new Set<number>()
  if (!node.for_each) return out
  const total = meta.items?.length ?? 0
  const units = Object.values(meta.units)
  if (node.for_each.on_error === "stop" && units.some((u) => exhaustedUnit(node, u))) {
    for (let i = 0; i < total; i++) if (!meta.units[unitKey(i)] && !meta.off?.includes(i)) out.add(i)
  } else if (meta.needs && units.some((u) => exhaustedUnit(node, u))) {
    for (let grew = true; grew; ) {
      grew = false
      for (let i = 0; i < total; i++) {
        if (out.has(i) || meta.units[unitKey(i)] || meta.off?.includes(i)) continue
        if (!meta.needs[i]!.some((j) => out.has(j) || gaveUp(node, meta.units[unitKey(j)]))) continue
        out.add(i)
        grew = true
      }
    }
  }
  return out
}

export function retryAt(node: FlowNode, unit: Unit): number {
  return Date.parse(unit.ended_at!) + Math.max(node.retry.delay_ms * node.retry.backoff ** (unit.failures - 1), unit.error?.retry_after_ms ?? 0)
}

const unitsOf = (node: FlowNode, meta: NodeMeta): number => (node.for_each ? (meta.items?.length ?? 0) : isProposing(node) ? totalUnits(node, meta) : 1)

/** What keeps a due attempt from starting now. */
function noRoom(node: FlowNode, meta: NodeMeta, index: number | undefined, world: World, concurrency: number): { why: HeldWhy; of: string } | undefined {
  if (executes(node)) {
    if (world.executing >= world.config.max_executions) return { why: "slots", of: String(world.config.max_executions) }
    if (world.executingHere >= concurrency) return { why: "flow_slots", of: String(concurrency) }
  }
  const level = asksModel(node) ? world.waits?.(isProposing(node) ? variant(node, meta, index!) : node) : undefined
  return level === undefined ? undefined : { why: "cap", of: level }
}

export function plan(fold: Fold, world: World): Plan {
  const run = fold.run
  const result: Plan = { blocked: false }
  const wake = (at: number) => { result.wake = result.wake === undefined ? at : Math.min(result.wake, at) }
  const give = (action: Action): Plan => ({ ...result, action })
  if (TERMINAL.has(run.status)) return result
  if (!fold.started) {
    const by = world.holder?.()
    if (by !== undefined) return by === run.waits_for ? result : give({ t: "hold", by })
    if (run.parent || world.activeRuns < world.config.max_runs) return give({ t: "run_start" })
    return run.held ? { blocked: true } : { blocked: true, action: { t: "queued", of: String(world.config.max_runs) } }
  }
  if (run.def.timeout_ms !== undefined) {
    const deadline = Date.parse(run.started_at!) + run.def.timeout_ms
    if (deadline <= world.now) return give({ t: "finish", status: "failed", error: { code: "timeout", message: "the run timed out" } })
    wake(deadline)
  }
  if (fold.exhausted) return give({ t: "finish", status: "failed", error: { code: "loop_exhausted", message: `a loop from "${fold.exhausted}" ran out`, node: fold.exhausted } })

  for (const node of run.def.nodes) {
    const state = run.nodes[node.id]!
    if (state.status !== "succeeded" && state.status !== "failed") continue
    const edges = out(run.def, node.id)
    if (edges.some((e) => run.edges[e.id]!.status === "pending")) return give({ t: "resolve", node: node.id })
    if (state.status === "failed" && !edges.some((e) => run.edges[e.id]!.status === "taken")) {
      return give({ t: "finish", status: "failed", error: { ...(state.error ?? { code: "failed", message: "node failed" }), node: node.id } })
    }
  }

  for (const node of run.def.nodes) {
    const meta = fold.nodes[node.id]!
    if (!meta.active) continue
    const units = Object.values(meta.units)
    const total = unitsOf(node, meta)
    for (const unit of units) {
      const at = { node: node.id, index: unit.index }
      const talk = node.type === "chat" ? chatOf(run.nodes[node.id]!, unit.index) : undefined
      // Neither the person's turn nor the agent's: ask the person.
      if (node.type === "chat" && ((unit.state === "running" && !unit.request && !talk?.replying) || spent(node, unit))) return give({ t: "chat_wait", ...at })
      if (unit.state === "running") {
        // Under `pages` the timeout is that of each request, and `max` bounds how many there are.
        if (node.timeout_ms !== undefined && !(node.type === "http" && node.pages) && unit.request?.kind !== "tool" && !unit.request?.picking && (node.type !== "chat" || talk?.replying)) {
          const deadline = Date.parse(unit.started_at!) + node.timeout_ms + (unit.waited ?? 0)
          if (deadline <= world.now) return give({ t: "fail_unit", ...at, error: { code: "timeout", message: `timed out after ${node.timeout_ms} ms` } })
          wake(deadline)
        }
        if (unit.request?.kind === "human" && !fold.paused && !world.holdDue) {
          const due = duePlan(unit.request, !!unit.reminded, world.now)
          if (due.act) return give({ t: due.act, ...at })
          if (due.wake !== undefined) wake(due.wake)
        }
        // One that waits for something is looked at once more when its time is up: see waits/watch.ts.
        if (unit.until && !unit.awaits) {
          if (Date.parse(unit.until) <= world.now) return give({ t: "wait_done", ...at })
          wake(Date.parse(unit.until))
        }
        if (unit.child) {
          const child = world.child(unit.child)
          if (!child) return give({ t: "child_missing", ...at })
          if (TERMINAL.has(child.status)) return give({ t: "child_done", ...at, child })
          const waiting = child.status === "waiting" || !!child.waits_for
          if (waiting !== !!unit.childWaiting) return give({ t: "child_waiting", ...at, waiting })
        }
      } else if (unit.state === "interrupted" && !unit.request && unit.stopped && !unit.stopped.cut) {
        // Stopped by a cap after a write: resume asks first.
        if (!fold.paused) return give({ t: "ask", ...at })
      } else if (unit.state === "interrupted" && !unit.request && careful(node)) {
        if (interrupted(node, unit) === "ask") return give({ t: "ask", ...at })
        if (interrupted(node, unit) === "fail") return give({ t: "fail_unit", ...at, error: { code: "interrupted", message: "the host stopped while this node was running", retryable: false } })
      }
    }
    if (meta.invalid) return give({ t: "node_done", node: node.id })
    const settled = units.every((u) => u.state === "done" || exhaustedUnit(node, u))
    if (settled && units.length + unreachableItems(node, meta).size + (meta.off?.length ?? 0) === total) return give({ t: "node_done", node: node.id })
  }

  if (!fold.paused) {
    const starts = new Set(startNodes(run.def))
    for (const node of run.def.nodes) {
      if (run.nodes[node.id]!.status !== "pending") continue
      if (fold.forced.includes(node.id)) return give({ t: "start_node", node: node.id })
      const incoming = forwardIn(run.def, node.id)
      if (!incoming.length) {
        if (starts.has(node.id)) return give({ t: "start_node", node: node.id })
        continue
      }
      const statuses = incoming.map((e) => run.edges[e.id]!.status)
      const all = statuses.every((s) => s !== "pending")
      const taken = statuses.includes("taken")
      if (taken && (node.join === "any" || all)) return give({ t: "start_node", node: node.id })
      if (all && !taken) return give({ t: "skip", node: node.id })
    }
    for (const node of run.def.nodes) {
      const meta = fold.nodes[node.id]!
      if (!meta.active) continue
      const units = Object.values(meta.units)
      const due: (number | undefined)[] = []
      for (const unit of units) {
        if (unit.state === "approved") due.push(unit.index)
        else if (unit.state === "interrupted" && !unit.request && (!careful(node) || interrupted(node, unit) === "rerun")) due.push(unit.index)
        else if (unit.state === "failed" && !exhaustedUnit(node, unit)) {
          const at = retryAt(node, unit)
          if (at <= world.now) due.push(unit.index)
          else wake(at)
        }
      }
      const total = unitsOf(node, meta)
      let open = units.filter((u) => u.state !== "done" && !exhaustedUnit(node, u)).length
      const never = unreachableItems(node, meta)
      for (let i = 0; i < total; i++) {
        const index = node.for_each || isProposing(node) ? i : undefined
        if (isProposing(node) && isPicker(node, i) && !proposed(node, meta)) continue
        if (meta.units[unitKey(index)] || never.has(i) || meta.off?.includes(i)) continue
        if (meta.needs && !meta.needs[i]!.every((j) => meta.off?.includes(j) || meta.units[unitKey(j)]?.state === "done")) continue
        if (node.for_each && open >= node.for_each.max_parallel) break
        due.push(index)
        open++
      }
      if (!due.length) continue
      const full = noRoom(node, meta, due[0], world, run.def.concurrency)
      if (full) {
        result.blocked = true
        if (meta.told?.includes(heldKey(full.why, full.of))) continue
        return give({ t: "held", node: node.id, index: due[0], ...full })
      }
      return give({ t: "start_unit", node: node.id, index: due[0] })
    }
  }

  const busy = Object.values(fold.nodes).some((m) => m.active)
  const pendingWork = result.blocked || fold.forced.length > 0
  if (!fold.paused && !busy && !pendingWork) return give({ t: "finish", status: "succeeded" })
  return result
}
