// A retried fan-out keeps the items that succeeded. The fold remembers them when the run is retried; the next start
// of the node decides which are still the same items, and journals that as `kept`.
import { cpSync, existsSync } from "node:fs"
import { evaluate } from "../../def/index.ts"
import type { Artifact, ForEach, Json } from "../../types.ts"
import type { NodeMeta, Unit } from "../fold.ts"
import { nodeDir } from "../journal.ts"
import type { Scope } from "../scope.ts"

export type Previous = { visit: number; items: Json[]; units: Record<string, Unit>; children: string[] }
/** `items` pairs an index of the new list with the index it had in `visit`. */
export type Kept = { visit: number; items: [number, number][] }

/** Only a fan-out that left something undone is remembered: one that had finished every item runs all again. */
export function remember(meta: NodeMeta, visit: number, children: string[]) {
  if (!meta.items?.length) return
  const units = Object.values(meta.units)
  // Cut off before it got anywhere after an earlier retry: what was remembered then still holds.
  if (!units.length) return
  if (units.filter((u) => u.state === "done").length === meta.items.length) return void delete meta.previous
  meta.previous = { visit, items: meta.items, units: { ...meta.units }, children: [...children] }
}

/** The same item is the one with the same `key`, or without a key the same value. Kept items must have kept needs. */
export function matchKept(each: ForEach, previous: Previous, items: Json[], needs: number[][] | undefined, scope: Scope, isolated: boolean): Kept | undefined {
  const name = (item: Json, index: number) => JSON.stringify(each.key === undefined ? item : String(evaluate(each.key, { ...scope, item, index })))
  const old = new Map<string, number[]>()
  previous.items.forEach((item, i) => {
    if (previous.units[String(i)]?.state !== "done") return
    const id = name(item, i)
    old.set(id, [...(old.get(id) ?? []), i])
  })
  const from = new Map<number, number>()
  items.forEach((item, i) => {
    const found = old.get(name(item, i))
    if (!found?.length) return
    const at = found.includes(i) ? found.indexOf(i) : 0
    // A worktree belongs to an index, so work in one cannot move.
    if (!isolated || found[at] === i) from.set(i, found.splice(at, 1)[0]!)
  })
  for (let dropped = !!needs; dropped; ) {
    dropped = false
    for (const i of from.keys()) if (needs![i]!.some((j) => !from.has(j))) dropped = from.delete(i)
  }
  return from.size ? { visit: previous.visit, items: [...from] } : undefined
}

/** Puts the remembered units back as the fold starts the node again. */
export function restore(meta: NodeMeta, kept: Kept | undefined, children: string[]): Artifact[] {
  const previous = meta.previous
  delete meta.previous
  if (!previous || !kept) return []
  return kept.items.flatMap(([to, from]) => {
    const unit = previous.units[String(from)]
    if (!unit) return []
    const artifacts = unit.artifacts?.map((a) => ({ ...a, index: to }))
    meta.units[String(to)] = { ...unit, index: to, attempt: undefined, ...(artifacts ? { artifacts } : {}) }
    if (previous.children[from]) children[to] = previous.children[from]!
    return artifacts ?? []
  })
}

/** Logs, prompts and outputs of the kept items go to the new visit, where `log` and the web page look. */
export function copyKeptFiles(root: string, run: string, node: string, visit: number, kept: Kept) {
  for (const [to, from] of kept.items) {
    const source = nodeDir(root, run, node, kept.visit, from)
    if (existsSync(source)) cpSync(source, nodeDir(root, run, node, visit, to), { recursive: true })
  }
}
