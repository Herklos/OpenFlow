// Layered graph layout. Loop edges are ignored for ranking and drawn as arcs that go back.
export type Direction = "lr" | "tb"
export type LayoutNode = { id: string; ui?: { x: number; y: number } }
export type LayoutEdge = { id: string; from: string; to: string; loop?: unknown }
export type Point = { x: number; y: number }
export type Box = { id: string; x: number; y: number; width: number; height: number; rank: number }
export type Route = { id: string; path: string; label: Point; loop: boolean; arrow: string; upright?: boolean }
export type Layout = { width: number; height: number; direction: Direction; boxes: Box[]; routes: Route[] }

export const NODE_W = 224
export const NODE_H = 92
/** Narrow screens show a column, with cards slim enough for two side by side. */
export const NODE_W_TB = 184
const GAP_RANK = { lr: 176, tb: 76 }
const GAP_SIDE = { lr: 28, tb: 16 }
const VIRTUAL = 28
const MARGIN = 24
const LOOP_STEP = { lr: 34, tb: 24 }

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

type Slot = { key: string; virtual: boolean }

function order(layers: Slot[][], links: [string, string][], looping: Set<string>): void {
  const prev = new Map<string, string[]>()
  const next = new Map<string, string[]>()
  for (const [a, b] of links) {
    next.set(a, [...(next.get(a) ?? []), b])
    prev.set(b, [...(prev.get(b) ?? []), a])
  }
  const sweep = (list: Slot[][], near: Map<string, string[]>) => {
    for (let i = 1; i < list.length; i++) {
      const at = new Map(list[i - 1]!.map((slot, n) => [slot.key, n]))
      const weight = new Map(list[i]!.map((slot, n) => {
        const found = (near.get(slot.key) ?? []).map((key) => at.get(key)).filter((v): v is number => v !== undefined)
        return [slot.key, found.length ? found.reduce((a, b) => a + b, 0) / found.length : n]
      }))
      list[i]!.sort((a, b) => weight.get(a.key)! - weight.get(b.key)!)
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    sweep(layers, prev)
    const back = [...layers].reverse()
    sweep(back, next)
  }
  sweep(layers, prev)
  // Nodes that send the run back go to the side the loop arcs run on, so the arcs cross fewer nodes.
  for (let i = 0; i < layers.length; i++) {
    if (i) sweep([layers[i - 1]!, layers[i]!], prev)
    layers[i]!.sort((a, b) => Number(looping.has(a.key)) - Number(looping.has(b.key)))
  }
}

/** Smooth curve through the points, leaving and arriving along the flow direction. */
function curve(points: Point[], direction: Direction): string {
  let path = `M ${points[0]!.x} ${points[0]!.y}`
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    path += direction === "lr" ? ` C ${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}` : ` C ${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}`
  }
  return path
}

const head = (tip: Point, way: "right" | "down" | "up" | "left"): string => {
  const [dx, dy] = way === "right" ? [1, 0] : way === "left" ? [-1, 0] : way === "down" ? [0, 1] : [0, -1]
  const bx = tip.x - dx * 8
  const by = tip.y - dy * 8
  return `M ${tip.x} ${tip.y} L ${bx - dy * 4.5} ${by - dx * 4.5} L ${bx + dy * 4.5} ${by + dx * 4.5} Z`
}

function forwardRoute(edge: LayoutEdge, points: Point[], direction: Direction): Route {
  const mid = Math.floor((points.length - 1) / 2)
  const a = points[mid]!
  const b = points[mid + 1]!
  // Fan-outs share the source, so their labels sit nearer the target where the curves have parted.
  const t = 0.58
  return { id: edge.id, path: curve(points, direction), label: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, loop: false, arrow: head(points[points.length - 1]!, direction === "lr" ? "right" : "down") }
}

/** A loop edge leaves the source and returns to the target on the far side of the graph. */
function loopRoute(edge: LayoutEdge, from: Box, to: Box, edgeSide: number, direction: Direction): Route {
  if (direction === "lr") {
    const s = { x: from.x + from.width * 0.4, y: from.y + from.height }
    const t = { x: to.x + to.width * 0.6, y: to.y + to.height }
    const path = `M ${s.x} ${s.y} C ${s.x} ${edgeSide} ${s.x} ${edgeSide} ${s.x - 24} ${edgeSide} L ${t.x + 24} ${edgeSide} C ${t.x} ${edgeSide} ${t.x} ${edgeSide} ${t.x} ${t.y}`
    return { id: edge.id, path, label: { x: (s.x + t.x) / 2, y: edgeSide }, loop: true, arrow: head(t, "up") }
  }
  const s = { x: from.x + from.width, y: from.y + from.height * 0.4 }
  const t = { x: to.x + to.width, y: to.y + to.height * 0.6 }
  const path = `M ${s.x} ${s.y} C ${edgeSide} ${s.y} ${edgeSide} ${s.y} ${edgeSide} ${s.y - 24} L ${edgeSide} ${t.y + 24} C ${edgeSide} ${t.y} ${edgeSide} ${t.y} ${t.x} ${t.y}`
  return { id: edge.id, path, label: { x: edgeSide, y: (s.y + t.y) / 2 }, loop: true, arrow: head(t, "left"), upright: true }
}

const ends = (from: Box, to: Box, direction: Direction): Point[] => direction === "lr"
  ? [{ x: from.x + from.width, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  : [{ x: from.x + from.width / 2, y: from.y + from.height }, { x: to.x + to.width / 2, y: to.y }]

function finish(boxes: Box[], edges: LayoutEdge[], via: Map<string, Point[]>, direction: Direction): Layout {
  const byId = new Map(boxes.map((box) => [box.id, box]))
  const right = Math.max(0, ...boxes.map((b) => b.x + b.width), ...[...via.values()].flat().map((p) => p.x))
  const bottom = Math.max(0, ...boxes.map((b) => b.y + b.height), ...[...via.values()].flat().map((p) => p.y))
  let loops = 0
  const routes: Route[] = []
  const usable = edges.filter((edge) => byId.has(edge.from) && byId.has(edge.to))
  // Shorter loops run nearer the nodes, so they are not crossed by longer ones.
  const span = (e: LayoutEdge) => Math.abs(byId.get(e.from)!.rank - byId.get(e.to)!.rank)
  const loopOrder = usable.filter((e) => e.loop).sort((a, b) => span(a) - span(b))
  for (const edge of usable.filter((e) => !e.loop)) {
    const [start, end] = ends(byId.get(edge.from)!, byId.get(edge.to)!, direction) as [Point, Point]
    routes.push(forwardRoute(edge, [start, ...(via.get(edge.id) ?? []), end], direction))
  }
  for (const edge of loopOrder) {
    loops++
    const side = (direction === "lr" ? bottom : right) + loops * LOOP_STEP[direction]
    routes.push(loopRoute(edge, byId.get(edge.from)!, byId.get(edge.to)!, side, direction))
  }
  const extra = loops * LOOP_STEP[direction]
  return {
    direction,
    boxes,
    routes,
    width: right + MARGIN + (direction === "tb" ? extra : 0),
    height: bottom + MARGIN + (direction === "lr" ? extra + (loops ? 8 : 0) : 0),
  }
}

function placed(nodes: LayoutNode[], edges: LayoutEdge[], ranks: Record<string, number>): Layout {
  const minX = Math.min(...nodes.map((n) => n.ui!.x))
  const minY = Math.min(...nodes.map((n) => n.ui!.y))
  const boxes = nodes.map((n) => ({ id: n.id, x: n.ui!.x - minX + MARGIN, y: n.ui!.y - minY + MARGIN, width: NODE_W, height: NODE_H, rank: ranks[n.id] ?? 0 }))
  return finish(boxes, edges, new Map(), "lr")
}

export function layoutGraph(nodes: LayoutNode[], edges: LayoutEdge[], direction: Direction = "lr"): Layout {
  if (!nodes.length) return { width: 0, height: 0, direction, boxes: [], routes: [] }
  const ids = nodes.map((n) => n.id)
  const ranks = rankNodes(ids, edges)
  // Hand-placed positions are drawn left to right; a narrow screen still gets the computed column.
  if (direction === "lr" && nodes.every((n) => n.ui)) return placed(nodes, edges, ranks)
  const layers: Slot[][] = Array.from({ length: Math.max(...ids.map((id) => ranks[id]!)) + 1 }, () => [])
  for (const id of ids) layers[ranks[id]!]!.push({ key: id, virtual: false })
  const links: [string, string][] = []
  const chains = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.loop || ranks[edge.from] === undefined || ranks[edge.to] === undefined) continue
    let last = edge.from
    const chain: string[] = []
    for (let r = ranks[edge.from]! + 1; r < ranks[edge.to]!; r++) {
      const key = `~${edge.id}~${r}`
      layers[r]!.push({ key, virtual: true })
      links.push([last, key])
      chain.push(key)
      last = key
    }
    links.push([last, edge.to])
    chains.set(edge.id, chain)
  }
  order(layers, links, new Set(edges.filter((e) => e.loop).map((e) => e.from)))
  const lr = direction === "lr"
  const width = lr ? NODE_W : NODE_W_TB
  const side = lr ? NODE_H : width
  const along = lr ? width : NODE_H
  const gap = GAP_SIDE[direction]
  const extent = (layer: Slot[]) => layer.reduce((sum, s) => sum + (s.virtual ? VIRTUAL : side), 0) + gap * Math.max(0, layer.length - 1)
  const widest = Math.max(...layers.map(extent))
  const boxes: Box[] = []
  const spots = new Map<string, number>()
  layers.forEach((layer, rank) => {
    const main = MARGIN + rank * (along + GAP_RANK[direction])
    let cross = MARGIN + (widest - extent(layer)) / 2
    for (const slot of layer) {
      const size = slot.virtual ? VIRTUAL : side
      if (slot.virtual) spots.set(slot.key, cross + size / 2)
      else boxes.push({ id: slot.key, x: lr ? main : cross, y: lr ? cross : main, width, height: NODE_H, rank })
      cross += size + gap
    }
  })
  const via = new Map<string, Point[]>()
  for (const [id, chain] of chains) {
    if (!chain.length) continue
    const points: Point[] = []
    for (const key of chain) {
      const rank = Number(key.slice(key.lastIndexOf("~") + 1))
      const main = MARGIN + rank * (along + GAP_RANK[direction])
      const cross = spots.get(key)!
      // Two points per passed rank keep the line straight while it crosses that rank.
      points.push(lr ? { x: main, y: cross } : { x: cross, y: main }, lr ? { x: main + along, y: cross } : { x: cross, y: main + along })
    }
    via.set(id, points)
  }
  return finish(boxes, edges, via, direction)
}

export type View = { x: number; y: number; scale: number }
export const MIN_SCALE = 0.25
export const MAX_SCALE = 2

/** Scale and offset that show the graph. Never shrinks below a readable size: the person pans instead. */
export function fitView(size: { width: number; height: number }, frame: { width: number; height: number }, floor = 0.55): View {
  if (!size.width || !size.height || !frame.width || !frame.height) return { x: 0, y: 0, scale: 1 }
  const scale = Math.max(floor, Math.min(1, frame.width / size.width, frame.height / size.height))
  const x = (frame.width - size.width * scale) / 2
  const y = (frame.height - size.height * scale) / 2
  return { scale, x: Math.max(0, x), y: Math.max(0, y) }
}

/** Zoom while keeping the frame point `at` still. */
export function zoomAt(view: View, factor: number, at: Point): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor))
  const k = scale / view.scale
  return { scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }
}
