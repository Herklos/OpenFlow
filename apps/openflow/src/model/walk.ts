// Arrow keys walk the graph along the track: one way follows it, the other steps between parallel stops.
import type { Layout, LayoutEdge } from "./layout.ts"

/** From the graph itself, with no stop to walk from: the picked one, or the first of the track. */
export const enter = (layout: Layout, picked = ""): string | undefined =>
  (layout.boxes.find((b) => b.id === picked) ?? [...layout.boxes].sort((a, b) => a.rank - b.rank || a.row - b.row)[0])?.id

export function walk(layout: Layout, edges: LayoutEdge[], from: string, key: string): string | undefined {
  const lr = layout.direction === "lr"
  const along = lr ? { next: "ArrowRight", prev: "ArrowLeft" } : { next: "ArrowDown", prev: "ArrowUp" }
  const across = lr ? { next: "ArrowDown", prev: "ArrowUp" } : { next: "ArrowRight", prev: "ArrowLeft" }
  const at = layout.boxes.find((b) => b.id === from)
  if (!at) return undefined
  const rowOf = (id: string) => layout.boxes.find((b) => b.id === id)?.row ?? 0
  const nearest = (ids: string[]) => ids.filter((id) => layout.boxes.some((b) => b.id === id)).sort((a, b) => Math.abs(rowOf(a) - at.row) - Math.abs(rowOf(b) - at.row))[0]
  if (key === along.next) return nearest(edges.filter((e) => e.from === from && !e.loop).map((e) => e.to))
  if (key === along.prev) return nearest(edges.filter((e) => e.to === from && !e.loop).map((e) => e.from))
  if (key !== across.next && key !== across.prev) return undefined
  const sign = key === across.next ? 1 : -1
  const side = layout.boxes
    .filter((b) => b.id !== from && Math.sign(b.row - at.row) === sign)
    .sort((a, b) => Math.abs(a.rank - at.rank) - Math.abs(b.rank - at.rank) || Math.abs(a.row - at.row) - Math.abs(b.row - at.row))[0]
  return side && Math.abs(side.rank - at.rank) <= 1 ? side.id : undefined
}
