// `for_each.once`: which items are left out when a node starts.
import { createHash } from "node:crypto"
import { evaluate } from "../../def/index.ts"
import { canonical } from "../../def/functions/index.ts"
import type { ForEach, Json } from "../../types.ts"
import { itemLabel, itemName } from "../items/label.ts"
import type { Scope } from "../scope.ts"
import { doneElsewhere } from "./store.ts"

export type Expanded = { items: Json[]; needs?: number[][]; once?: string[]; left_out?: number }

const keyOf = (value: Json) => {
  const text = canonical(value)
  return text.length <= 200 ? text : `sha256:${createHash("sha256").update(text).digest("hex")}`
}

/** `needs` holds indices into `items`; a need that was left out is already met. Throws on an item without a value. */
export function onceOnly(root: string, flow: string, node: string, run: string, each: ForEach, items: Json[], needs: number[][] | undefined, scope: Scope): Expanded {
  const done = doneElsewhere(root, flow, node, run)
  const keys = items.map((item, index) => {
    const value = evaluate(each.once!, Object.assign({ ...scope }, { item, index }))
    if (value === null || value === "") throw new Error(`for_each.once of ${itemLabel(index, itemName(each, item, index, scope))} is empty: ${each.once}`)
    return keyOf(value)
  })
  const kept: number[] = []
  const taken = new Set<string>()
  keys.forEach((key, i) => {
    if (done.has(key) || taken.has(key)) return
    taken.add(key)
    kept.push(i)
  })
  const at = new Map(kept.map((old, i) => [old, i]))
  return {
    items: kept.map((i) => items[i]!),
    once: kept.map((i) => keys[i]!),
    ...(needs ? { needs: kept.map((i) => needs[i]!.flatMap((j) => at.get(j) ?? [])) } : {}),
    ...(kept.length < items.length ? { left_out: items.length - kept.length } : {}),
  }
}
