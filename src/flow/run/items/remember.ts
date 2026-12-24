// What the fold itself keeps of a retried fan-out. Pure: the web replay folds journals too.
import type { Artifact, Json } from "../../types.ts"
import type { NodeMeta, Unit } from "../fold.ts"

export type Previous = { visit: number; items: Json[]; units: Record<string, Unit>; children: string[] }
/** `items` pairs an index of the new list with the index it had in `visit`. */
export type Kept = { visit: number; items: [number, number][] }

/** Only a fan-out that left something undone is remembered: one that had finished every item runs all again. */
export function remember(meta: NodeMeta, visit: number, children: string[]) {
  if (!meta.items?.length) return
  const units = Object.values(meta.units)
  // Cut off before it got anywhere after an earlier retry: what was remembered then still holds.
  if (!units.length) return
  if (units.filter((u) => u.state === "done").length === meta.items.length - (meta.off?.length ?? 0)) return void delete meta.previous
  meta.previous = { visit, items: meta.items, units: { ...meta.units }, children: [...children] }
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
