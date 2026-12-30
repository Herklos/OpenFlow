// What `run` says of a list while it is at work: how far it is, from time to time, and each failed item at once.
import { applyEvent, foldAll, unitKey, type Fold, type NodeMeta } from "../../run/fold.ts"
import { itemLabel, itemName } from "../../run/items/label.ts"
import { hydrate } from "../../run/journal.ts"
import { readEvents } from "../../run/read.ts"
import { exhaustedUnit, unreachableItems } from "../../run/scheduler.ts"
import { scopeOf } from "../../run/scope.ts"
import type { FlowEvent, FlowNode, Json } from "../../types.ts"
import { oneLine } from "../common.ts"
import { failedItem, itemCount } from "./words.ts"

/** A list says how far it is at most this many times, however long it is. */
const TIMES = 10

export function namesOf(fold: Fold, node: FlowNode): (index: number) => string | undefined {
  const { items, now } = fold.nodes[node.id]!
  const scope = scopeOf(fold, undefined, undefined, now)
  return (index) => itemName(node.for_each!, items?.[index] ?? null, index, scope)
}

/** Nothing is left to run: the line that ends the step has the count. */
function over(node: FlowNode, meta: NodeMeta): boolean {
  const units = Object.values(meta.units)
  return units.every((u) => u.state === "done" || exhaustedUnit(node, u)) && units.length + unreachableItems(node, meta).size + (meta.off?.length ?? 0) === meta.items!.length
}

/**
 * The lines of each event of a run, given in order; `describe` words what is not about the items of a list.
 * Events up to `after` are read here without a word, so a run followed again goes on where it was.
 */
export function listProgress(root: string, run: string, after: number, describe: (event: FlowEvent) => string | undefined): (event: FlowEvent) => string[] {
  let fold: Fold | undefined
  const said = new Map<string, number>()
  const take = (raw: FlowEvent): string[] => {
    const event = hydrate(root, run, raw)
    if (fold) applyEvent(fold, event)
    else fold = foldAll([event], run)
    const usual = describe(raw)
    const lines = usual === undefined ? [] : [usual]
    const { node: id, visit, index, attempt } = event.data as { node?: string; visit?: number; index?: number; attempt?: number }
    const node = fold?.run.def.nodes.find((n) => n.id === id)
    if (!fold || !node?.for_each) return lines
    const state = fold.run.nodes[node.id]!
    const meta = fold.nodes[node.id]!
    if (!state.items || state.visit !== visit) return lines
    if (event.type === "node_started") said.set(node.id, state.items.done)
    // Why it failed was said as each item did.
    if (event.type === "node_finished") return state.status === "succeeded" || state.failed?.length ? [`${node.id} ${state.status}  ${itemCount(state.items)}`] : lines
    if (index === undefined || (event.type !== "attempt_finished" && event.type !== "node_decided")) return lines
    const unit = meta.units[unitKey(index)]
    if (unit?.state === "failed" && unit.error) {
      const name = namesOf(fold, node)(index)
      const line = `${node.id}: ${exhaustedUnit(node, unit) ? failedItem({ index, name, error: unit.error }) : `${itemLabel(index, name)} attempt ${attempt} failed: ${oneLine(unit.error.message)}`}`
      return event.type === "attempt_finished" ? [line] : [...lines, line]
    }
    const { done, total } = state.items
    if (done - (said.get(node.id) ?? 0) < Math.ceil(total / TIMES) || over(node, meta)) return lines
    said.set(node.id, done)
    return [...lines, `${node.id}: ${itemCount(state.items)}`]
  }
  if (after) for (const event of readEvents(root, run)) if (event.seq <= after) take(event)
  return take
}
