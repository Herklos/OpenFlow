// Carries out one step the scheduler chose.
import { findCycle } from "../def/graph.ts"
import { truthy } from "../def/expr-eval.ts"
import { evaluate } from "../def/index.ts"
import { asksModel } from "../talk/node.ts"
import { askPerson } from "../talk/turn.ts"
import { ownsTree } from "../trees/parse.ts"
import type { ChatNode, FlowNode, ForEach, Json, NodeError } from "../types.ts"
import { endNote, resolveEdges, runOutputs } from "./edges.ts"
import { childOutcome } from "./exec/flow.ts"
import { peopleFields } from "../people/may.ts"
import { checkFields, interruptedRequest } from "./exec/human.ts"
import { fail, messageOf } from "./exec/outcome.ts"
import { TERMINAL, unitKey } from "./fold.ts"
import { matchKept } from "./items/kept.ts"
import { itemLabel, itemName } from "./items/label.ts"
import type { Kept } from "./items/remember.ts"
import { createChild, finishAttempt, launch } from "./launch.ts"
import type { Host, Live, Position } from "./live.ts"
import { freeMergeLock } from "./merge-lock.ts"
import type { Action } from "./scheduler.ts"
import { scopeOf, type Scope } from "./scope.ts"
import { dropTrees, proposalsResult } from "./proposals/finish.ts"
import { draw, isPicker, isProposing, variant } from "./proposals/units.ts"
import { onceOnly, takenElsewhere, type Expanded } from "./state/once.ts"
import { readKept } from "./state/store.ts"

export function finishRun(host: Host, live: Live, status: "succeeded" | "failed" | "cancelled", error?: NodeError & { node?: string }, by?: string) {
  let outputs: Record<string, Json> | undefined
  if (status === "succeeded") {
    try { outputs = runOutputs(live.fold) } catch (e) {
      status = "failed"
      error = { code: "outputs_failed", message: messageOf(e) }
    }
  }
  const note = status === "succeeded" ? endNote(live.fold) : undefined
  host.emit(live, "run_finished", { status, outputs, error, ...(note ? { note } : {}), ...(by === undefined ? {} : { by }) })
}

/** The engine holds the run no longer. `at_work`: something of it could not be stopped in time. */
export function letGo(root: string, live: Live, at_work: boolean) {
  live.journal.close()
  const { run } = live.fold
  if (at_work || !TERMINAL.has(run.status) || !run.def.nodes.some((node) => node.type === "script")) return
  const places = Object.values(run.nodes).flatMap((node) => node.worktree?.checkout ?? [])
  for (const dir of new Set([root, ...places])) freeMergeLock(dir, live.id)
}

/** Keys and needs are read once, here, and journaled as indices. Throws on a bad list. */
function dependencies(each: ForEach, items: Json[], scope: Scope): number[][] {
  const read = (expr: string, item: Json, index: number) => evaluate(expr, { ...scope, item, index })
  const isKey = (v: Json): v is string | number => typeof v === "string" || typeof v === "number"
  const at = new Map<string, number>()
  const named = (i: number) => itemLabel(i, itemName(each, items[i]!, i, scope))
  items.forEach((item, i) => {
    const key = read(each.key!, item, i)
    if (!isKey(key) || key === "") throw new Error(`for_each.key of ${named(i)} is not a name`)
    if (at.has(String(key))) throw new Error(`for_each.key "${key}" is used twice`)
    at.set(String(key), i)
  })
  const needs = items.map((item, i) => {
    const list = read(each.needs!, item, i) ?? []
    if (!Array.isArray(list) || !list.every(isKey)) throw new Error(`for_each.needs of ${named(i)} is not a list of keys`)
    return list.map((key) => {
      const j = at.get(String(key))
      if (j === undefined) throw new Error(`${named(i)} needs "${key}", which no item has`)
      return j
    })
  })
  const cycle = findCycle(needs.map((_, i) => String(i)), (id) => needs[Number(id)]!.map(String))
  if (cycle) throw new Error(`for_each.needs has a cycle through items ${cycle.join(" -> ")}`)
  return needs
}

function expand(host: Host, live: Live, node: FlowNode, now: string): Partial<Expanded> & { invalid?: NodeError; kept?: Kept; order?: number[] } {
  if (isProposing(node)) return { order: draw(node.proposals.count) }
  if (!node.for_each) return {}
  const bad = (message: string) => ({ items: [], invalid: { code: "invalid_items", message, retryable: false } })
  try {
    const scope = scopeOf(live.fold, undefined, undefined, now)
    const items = evaluate(node.for_each.items, scope)
    if (!Array.isArray(items)) return bad(`for_each.items is not a list: ${node.for_each.items}`)
    const needs = node.for_each.key === undefined ? undefined : dependencies(node.for_each, items, scope)
    const { when, once: key } = node.for_each
    const off = new Set(when === undefined ? [] : items.flatMap((item, index) => (truthy(evaluate(when, { ...scope, item, index })) ? [] : [index])))
    const once = key === undefined ? undefined : onceOnly(host.options.root, live.fold.run.flow, node.id, live.id, node.for_each, items, needs, scope, off, takenElsewhere(host.open(), live.fold.run.flow, node.id, live.id))
    const list: Partial<Expanded> & { items: Json[] } = once ?? { items, ...(needs ? { needs } : {}), ...(off.size ? { off: [...off] } : {}) }
    // Items already kept by this run stay in the list: `once` only leaves out what other runs finished.
    const previous = live.fold.nodes[node.id]!.previous
    const isolated = ownsTree(node)
    const kept = previous && matchKept(node.for_each, previous, list.items, list.needs, scope, isolated)
    // Work kept from before for an item that `when` now skips is dropped.
    if (kept && list.off) kept.items = kept.items.filter(([to]) => !list.off!.includes(to))
    return kept?.items.length ? { ...list, kept } : list
  } catch (e) {
    return bad(messageOf(e))
  }
}

function nodeResult(live: Live, node: FlowNode): { status: "succeeded" | "failed"; output?: Json; error?: NodeError; skipped?: number; failed?: { index: number; error: NodeError; name?: string }[] } {
  const meta = live.fold.nodes[node.id]!
  if (meta.invalid) return { status: "failed", error: meta.invalid }
  if (!node.for_each) {
    const unit = meta.units[""]!
    return unit.state === "done" ? { status: "succeeded", output: unit.output ?? null } : { status: "failed", output: unit.output, error: unit.error }
  }
  const units = (meta.items ?? []).map((_, i) => meta.units[unitKey(i)])
  const output = units.map((u) => (u?.state === "done" ? u.output ?? null : null))
  const bad = units.filter((u) => u !== undefined && u.state !== "done")
  const skipped = units.filter((u) => !u).length
  const unreached = skipped - (meta.off?.length ?? 0)
  if (!bad.length && !unreached) return { status: "succeeded", output, ...(skipped ? { skipped } : {}) }
  const scope = scopeOf(live.fold, undefined, undefined, meta.now)
  const failed = bad.map((u) => {
    const name = itemName(node.for_each!, meta.items![u.index!] ?? null, u.index!, scope)
    return { index: u.index!, ...(name === undefined ? {} : { name }), error: u.error ?? { code: "failed", message: "failed" } }
  })
  const counted = { ...(failed.length ? { failed } : {}), ...(skipped ? { skipped } : {}) }
  if (node.for_each.allow_failed) return { status: "succeeded", output, ...counted }
  const rest = skipped ? `, ${skipped} skipped` : ""
  const message = `${bad.length} of ${units.length} items failed${rest}${failed.length ? `; ${itemLabel(failed[0]!.index, failed[0]!.name)}: ${bad[0]?.error?.message ?? ""}` : ""}`
  return { status: "failed", output, error: { code: "items_failed", message }, ...counted }
}

export function act(host: Host, live: Live, action: Action) {
  if (action.t === "hold") return host.emit(live, "run_held", { by: action.by })
  if (action.t === "queued") return host.emit(live, "run_held", { why: "runs", for: action.of })
  if (action.t === "run_start") {
    const kept = live.fold.state ? {} : readKept(host.options.root, live.fold.run.flow).values
    return host.emit(live, "run_started", Object.keys(kept).length ? { state: kept } : {})
  }
  if (action.t === "finish") return finishRun(host, live, action.status, action.error)
  if (action.t === "resolve") return host.emit(live, "edges_resolved", resolveEdges(live.fold, action.node))
  const node = live.fold.run.def.nodes.find((n) => n.id === action.node)!
  const state = live.fold.run.nodes[node.id]!
  if (action.t === "held") return host.emit(live, "node_held", { node: node.id, visit: state.visit, index: action.index, why: action.why, for: action.of })
  if (action.t === "skip") return host.emit(live, "node_skipped", { node: node.id })
  if (action.t === "start_node") {
    const now = host.now().toISOString()
    const { accepted } = live.fold.nodes[node.id]!
    host.emit(live, "node_started", { node: node.id, visit: state.visit + 1, now, ...expand(host, live, node, now) })
    if (accepted !== undefined) host.emit(live, "node_finished", { node: node.id, visit: state.visit, status: "succeeded", output: accepted, accepted: true })
    return
  }
  if (action.t === "node_done" && isProposing(node) && !live.fold.nodes[node.id]!.invalid) {
    const trees = live.fold.nodes[node.id]!.worktrees
    const result = proposalsResult(live.fold, node)
    host.emit(live, "node_finished", { node: node.id, visit: state.visit, ...result })
    // Read before the fold forgets them: a failed node keeps them all, to be looked at.
    if (result.picked) dropTrees(host.options.root, Object.entries(trees).filter(([key]) => key !== unitKey(result.picked!.index)).map(([, tree]) => tree))
    return
  }
  if (action.t === "node_done") return host.emit(live, "node_finished", { node: node.id, visit: state.visit, ...nodeResult(live, node) })
  if (action.t === "start_unit") {
    const asked = isProposing(node) ? (isPicker(node, action.index) && node.proposals.pick === "person" ? undefined : variant(node, live.fold.nodes[node.id]!, action.index!)) : node
    if (asked && asksModel(asked) && host.hold(live, asked)) return
    return launch(host, live, node, action.index)
  }

  const unit = live.fold.nodes[node.id]!.units[unitKey(action.index)]!
  const at: Position = { node: node.id, visit: state.visit, index: action.index, attempt: unit.attempts }
  // Timed out after the write left: trying again would send it twice.
  if (action.t === "fail_unit") return finishAttempt(host, live, at, { status: "failed", error: unit.sent ? { ...action.error, retryable: false } : action.error })
  if (action.t === "chat_wait") return askPerson(host, live, node as ChatNode, at)
  if (action.t === "remind") return host.emit(live, "node_reminded", { ...at, request: unit.request })
  if (action.t === "expire") {
    const { noPerson, dry, config } = host.options
    const checked = checkFields(unit.request!.fields, peopleFields(noPerson || dry ? undefined : config().people, unit.request!.fields, {}).fields)
    const fields = "fields" in checked ? checked.fields : {}
    return host.emit(live, "node_decided", { node: node.id, visit: state.visit, index: action.index, choice: unit.request!.on_due, note: "the due date passed", fields, by: "due" })
  }
  if (action.t === "wait_done") return finishAttempt(host, live, at, { status: "succeeded", output: null })
  if (action.t === "ask") return host.emit(live, "node_waiting", { ...at, request: interruptedRequest(node.id, host.now().toISOString(), unit.stopped && !unit.stopped.cut ? "budget" : undefined, unit.cuts) })
  if (action.t === "child_waiting") return host.emit(live, "node_waiting", { ...at, child: action.waiting })
  if (action.t === "child_done") return finishAttempt(host, live, at, childOutcome(action.child))
  if (node.type !== "flow") return finishAttempt(host, live, at, fail("subflow_failed", "not a flow node", false))
  createChild(host, live, node, at, unit.child!)
}
