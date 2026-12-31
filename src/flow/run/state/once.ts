// `for_each.once`: which items are left out when a node starts.
import { createHash } from "node:crypto"
import { evaluate } from "../../def/index.ts"
import { canonical } from "../../def/functions/index.ts"
import type { ForEach, Json } from "../../types.ts"
import { itemLabel, itemName } from "../items/label.ts"
import type { Live } from "../live.ts"
import { TERMINAL } from "../fold.ts"
import { exhaustedUnit } from "../scheduler.ts"
import type { Scope } from "../scope.ts"
import { doneElsewhere } from "./store.ts"

export type Expanded = { items: Json[]; needs?: number[][]; once?: string[]; left_out?: number; /** Indices `when` skips. */ off?: number[] }

const keyOf = (value: Json) => {
  const text = canonical(value)
  return text.length <= 200 ? text : `sha256:${createHash("sha256").update(text).digest("hex")}`
}

/** The items of `node` that other runs of the flow have taken and not ended: at work, asked about, to be tried again, or still to come. */
export function takenElsewhere(open: Iterable<Live>, flow: string, node: string, run: string): Set<string> {
  const keys = new Set<string>()
  for (const { id, fold } of open) {
    const meta = fold.nodes[node]
    const asked = fold.run.def.nodes.find((n) => n.id === node)
    if (id === run || fold.run.flow !== flow || TERMINAL.has(fold.run.status) || !meta?.active || !asked) continue
    meta.once?.forEach((key, i) => {
      const unit = meta.units[String(i)]
      if (key && !(unit && (unit.state === "done" || exhaustedUnit(asked, unit)))) keys.add(key)
    })
  }
  return keys
}

/** `needs` holds indices into `items`; a need that an earlier run finished is met, and what needs an item of a run at work waits with it. Throws on an item without a value. */
export function onceOnly(root: string, flow: string, node: string, run: string, each: ForEach, items: Json[], needs: number[][] | undefined, scope: Scope, off: Set<number>, elsewhere: Set<string>): Expanded {
  const done = doneElsewhere(root, flow, node, run)
  const keys = items.map((item, index) => {
    const value = evaluate(each.once!, Object.assign({ ...scope }, { item, index }))
    // An item that `when` skips is never marked done, and must not take the key from one that runs.
    if (off.has(index)) return ""
    if (value === null || value === "") throw new Error(`for_each.once of ${itemLabel(index, itemName(each, item, index, scope))} is empty: ${each.once}`)
    return keyOf(value)
  })
  const held = new Set(keys.flatMap((key, i) => (!off.has(i) && !done.has(key) && elsewhere.has(key) ? [i] : [])))
  for (let size = -1; needs && size !== held.size;) {
    size = held.size
    needs.forEach((list, i) => { if (list.some((j) => held.has(j))) held.add(i) })
  }
  const kept: number[] = []
  const taken = new Set<string>()
  keys.forEach((key, i) => {
    if (held.has(i)) return
    if (!off.has(i)) {
      if (done.has(key) || taken.has(key)) return
      taken.add(key)
    }
    kept.push(i)
  })
  const at = new Map(kept.map((old, i) => [old, i]))
  return {
    items: kept.map((i) => items[i]!),
    once: kept.map((i) => keys[i]!),
    ...(off.size ? { off: [...off].flatMap((i) => at.get(i) ?? []) } : {}),
    ...(needs ? { needs: kept.map((i) => needs[i]!.flatMap((j) => at.get(j) ?? [])) } : {}),
    ...(kept.length < items.length ? { left_out: items.length - kept.length } : {}),
  }
}
