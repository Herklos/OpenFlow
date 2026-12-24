// Schematic layout. Stops sit on a grid: ranks along the flow, rows across it. The longest ordinary route is the
// main line on row 0; branches take the rows below. Loop edges are ignored for ranking and drawn as sidings.
import { routeEdges, type Point, type Route } from "./routes.ts"

export { fitView, zoomAt, fitStage, LEGIBLE, MIN_SCALE, MAX_SCALE, type View } from "./view.ts"
export type { Point, Route }
export type Direction = "lr" | "tb"
export type LayoutNode = { id: string; ui?: { x: number; y: number } }
export type LayoutEdge = { id: string; from: string; to: string; loop?: unknown; on?: string; when?: string }
export type Box = { id: string; x: number; y: number; width: number; height: number; rank: number; row: number }
/** `offset` maps saved `ui` positions to drawing coordinates: drawing = ui + offset. */
export type Layout = { width: number; height: number; direction: Direction; boxes: Box[]; routes: Route[]; offset: Point }

export const NODE_W = 224
export const NODE_H = 64
/** Narrow screens run top to bottom, with stops slim enough for two side by side. */
export const NODE_W_TB = 168
export const GRID = {
  lr: { along: NODE_W, side: NODE_H, gapAlong: 96, gapSide: 40 },
  tb: { along: NODE_H, side: NODE_W_TB, gapAlong: 72, gapSide: 18 },
}
export const MARGIN = 28

/** Longest path from a start node over forward edges. Cycles that slip through are cut where they are met. */
export function rankNodes(ids: string[], edges: LayoutEdge[]): Record<string, number> {
  const into = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const edge of edges) if (!edge.loop && into.has(edge.from)) into.get(edge.to)?.push(edge.from)
  const rank: Record<string, number> = {}
  const open = new Set<string>()
  const visit = (id: string): number => {
    if (rank[id] !== undefined) return rank[id]!
    if (open.has(id)) return 0
    open.add(id)
    let best = 0
    for (const from of into.get(id) ?? []) best = Math.max(best, visit(from) + 1)
    open.delete(id)
    rank[id] = best
    return best
  }
  for (const id of ids) visit(id)
  return rank
}

/** The spine of the flow: the heaviest forward path, where ordinary success edges outweigh the detours. */
export function mainLine(ids: string[], edges: LayoutEdge[], ranks: Record<string, number>): string[] {
  const score = new Map<string, number>()
  const came = new Map<string, string>()
  const byRank = [...ids].sort((a, b) => ranks[a]! - ranks[b]!)
  const detour = (edge: LayoutEdge) => edge.on === "failure" || edge.on === "exhausted"
  // A stop that failures lead to is where things go wrong: the spine passes it by when it can.
  const aside = new Set(edges.filter((e) => !e.loop && detour(e)).map((e) => e.to))
  for (const id of byRank) {
    for (const edge of edges) {
      if (edge.loop || edge.to !== id || ranks[edge.from] === undefined || ranks[edge.from]! >= ranks[id]!) continue
      const value = (score.get(edge.from) ?? 0) + (detour(edge) || aside.has(id) ? -15 : 10)
      if (value > (score.get(id) ?? 0)) { score.set(id, value); came.set(id, edge.from) }
    }
  }
  let end = byRank[0]
  for (const id of byRank) if ((score.get(id) ?? 0) > (score.get(end!) ?? 0)) end = id
  const line: string[] = []
  for (let id: string | undefined = end; id !== undefined; id = came.get(id)) line.unshift(id)
  return line
}

type Placed = { rows: Record<string, number>; lanes: Map<string, number> }

function assignRows(ids: string[], edges: LayoutEdge[], ranks: Record<string, number>): Placed {
  const taken = new Map<string, string>()
  const rows: Record<string, number> = {}
  const main = mainLine(ids, edges, ranks)
  for (let r = ranks[main[0]!]!; r <= ranks[main[main.length - 1]!]!; r++) taken.set(`${r},0`, "main")
  for (const id of main) { rows[id] = 0; taken.set(`${ranks[id]},0`, id) }
  const forward = edges.filter((e) => !e.loop && ranks[e.from] !== undefined && ranks[e.to] !== undefined)
  const rest = ids.filter((id) => rows[id] === undefined).sort((a, b) => ranks[a]! - ranks[b]!)
  for (const id of rest) {
    const from = forward.filter((e) => e.to === id).map((e) => rows[e.from]).filter((r): r is number => r !== undefined)
    let row = from.length ? Math.min(...from) : 0
    while (taken.has(`${ranks[id]},${row}`)) row++
    rows[id] = row
    taken.set(`${ranks[id]},${row}`, id)
  }
  // An edge that passes over ranks needs a clear lane through them, shared only with edges to the same stop.
  const lanes = new Map<string, number>()
  const long = forward.filter((e) => ranks[e.to]! - ranks[e.from]! > 1)
  for (const edge of long) {
    const mine = `>${edge.to}`
    const free = (row: number) => {
      for (let r = ranks[edge.from]! + 1; r < ranks[edge.to]!; r++) {
        const owner = taken.get(`${r},${row}`)
        const onMain = owner === "main" && main.includes(edge.from) && main.includes(edge.to) && row === 0
        if (owner !== undefined && owner !== mine && !onMain) return false
      }
      return true
    }
    let lane = [rows[edge.from]!, rows[edge.to]!].find(free)
    for (let row = 1; lane === undefined; row++) if (free(row)) lane = row
    for (let r = ranks[edge.from]! + 1; r < ranks[edge.to]!; r++) if (!taken.has(`${r},${lane}`) || taken.get(`${r},${lane}`) === "main") taken.set(`${r},${lane}`, mine)
    lanes.set(edge.id, lane)
  }
  return { rows, lanes }
}

export function layoutGraph(nodes: LayoutNode[], edges: LayoutEdge[], direction: Direction = "lr"): Layout {
  if (!nodes.length) return { width: 0, height: 0, direction, boxes: [], routes: [], offset: { x: 0, y: 0 } }
  const ids = nodes.map((n) => n.id)
  const known = new Set(ids)
  const usable = edges.filter((e) => known.has(e.from) && known.has(e.to))
  const ranks = rankNodes(ids, usable)
  const { rows, lanes } = assignRows(ids, usable, ranks)
  const g = GRID[direction]
  const lr = direction === "lr"
  const moved = new Set<string>()
  const boxes: Box[] = nodes.map((node) => {
    const along = MARGIN + ranks[node.id]! * (g.along + g.gapAlong)
    const across = MARGIN + rows[node.id]! * (g.side + g.gapSide)
    // Hand-placed positions are drawn left to right; a narrow screen keeps the computed column.
    const own = lr ? node.ui : undefined
    if (own) moved.add(node.id)
    return { id: node.id, x: own?.x ?? (lr ? along : across), y: own?.y ?? (lr ? across : along), width: lr ? g.along : g.side, height: NODE_H, rank: ranks[node.id]!, row: rows[node.id]! }
  })
  // Keep everything on the canvas, however the saved positions were written.
  const offset = moved.size
    ? { x: MARGIN - Math.min(...boxes.map((b) => b.x)), y: MARGIN - Math.min(...boxes.map((b) => b.y)) }
    : { x: 0, y: 0 }
  for (const box of boxes) { box.x += offset.x; box.y += offset.y }
  const routes = routeEdges(boxes, usable, lanes, moved, direction)
  const points = routes.flatMap((r) => r.points)
  // A column has its sidings on the right, with their labels turned along them.
  const width = Math.max(...boxes.map((b) => b.x + b.width), ...points.map((p) => p.x + (lr ? 0 : 8))) + MARGIN
  const height = Math.max(...boxes.map((b) => b.y + b.height), ...points.map((p) => p.y)) + MARGIN
  return { width, height, direction, boxes, routes, offset }
}
