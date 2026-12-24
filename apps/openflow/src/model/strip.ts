// The small drawing of a flow: the stage's grid squeezed to 48 px high.
import { layoutGraph, type LayoutEdge, type LayoutNode } from "./layout.ts"
import { roundPath } from "./routes.ts"

export const STRIP_H = 48
export type StripDot = { id: string; x: number; y: number }
export type StripLine = { id: string; path: string; loop: boolean }
export type StripShape = { width: number; height: number; dots: StripDot[]; lines: StripLine[] }

const EDGE = 8
const STEP = 26

export function stripShape(nodes: LayoutNode[], edges: LayoutEdge[], maxWidth = 200): StripShape {
  // Hand-placed positions are left out: the strip shows how the track connects.
  const layout = layoutGraph(nodes.map((n) => ({ id: n.id })), edges, "lr")
  if (!layout.boxes.length) return { width: 0, height: STRIP_H, dots: [], lines: [] }
  const ranks = Math.max(...layout.boxes.map((b) => b.rank))
  const rows = Math.max(...layout.boxes.map((b) => b.row))
  const dx = ranks ? Math.min(STEP, (maxWidth - EDGE * 2) / ranks) : 0
  const looped = edges.some((e) => e.loop)
  const room = STRIP_H - EDGE * 2 - (looped ? 8 : 0)
  const dy = rows ? Math.min(14, room / rows) : 0
  const top = (STRIP_H - rows * dy - (looped ? 8 : 0)) / 2
  const dots = layout.boxes.map((b) => ({ id: b.id, x: EDGE + b.rank * dx, y: top + b.row * dy }))
  const at = new Map(dots.map((d) => [d.id, d]))
  const under = Math.min(STRIP_H - 3, top + rows * dy + 10)
  const lines = edges.flatMap((edge) => {
    const from = at.get(edge.from)
    const to = at.get(edge.to)
    if (!from || !to) return []
    const turn = from.x + Math.min(dx / 2, Math.max(4, (to.x - from.x) / 2))
    const points = edge.loop
      ? [from, { x: from.x, y: under }, { x: to.x, y: under }, to]
      : [from, { x: turn, y: from.y }, { x: turn, y: to.y }, to]
    return [{ id: edge.id, path: roundPath(points.filter((p, i) => !i || p.x !== points[i - 1]!.x || p.y !== points[i - 1]!.y), 5), loop: Boolean(edge.loop) }]
  })
  return { width: EDGE * 2 + ranks * dx, height: STRIP_H, dots, lines }
}
