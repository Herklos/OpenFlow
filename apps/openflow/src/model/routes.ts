// Track geometry. Everything is worked out as (along the flow, across it) and mapped to x and y at the end.
import type { Box, Direction, LayoutEdge } from "./layout.ts"

export type Point = { x: number; y: number }
export type Route = {
  id: string
  path: string
  points: Point[]
  /** Middle of the longest straight run along the flow: where a label or an insert button goes. */
  label: Point
  /** Width free for a label there. */
  room: number
  loop: boolean
  arrow: string
}

type P = { a: number; c: number }
type B = { id: string; a: number; c: number; along: number; side: number }

const TURN = 20
const RADIUS = 12
const LOOP_GAP = 28
const LOOP_STEP = 24

/** A polyline with its corners rounded. */
export function roundPath(points: Point[], radius = RADIUS): string {
  if (points.length < 2) return ""
  let d = `M ${points[0]!.x} ${points[0]!.y}`
  for (let i = 1; i < points.length - 1; i++) {
    const [p, q, n] = [points[i - 1]!, points[i]!, points[i + 1]!]
    const before = Math.hypot(q.x - p.x, q.y - p.y)
    const after = Math.hypot(n.x - q.x, n.y - q.y)
    const r = Math.min(radius, before / 2, after / 2)
    const from = { x: q.x + ((p.x - q.x) / before) * r, y: q.y + ((p.y - q.y) / before) * r }
    const to = { x: q.x + ((n.x - q.x) / after) * r, y: q.y + ((n.y - q.y) / after) * r }
    d += ` L ${from.x} ${from.y} Q ${q.x} ${q.y} ${to.x} ${to.y}`
  }
  const end = points[points.length - 1]!
  return `${d} L ${end.x} ${end.y}`
}

/** Drops repeated and collinear points, so every remaining one is a real corner. */
function simplify(points: P[]): P[] {
  const out: P[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (last && last.a === p.a && last.c === p.c) continue
    const prior = out[out.length - 2]
    if (last && prior && ((prior.a === last.a && last.a === p.a) || (prior.c === last.c && last.c === p.c))) out.pop()
    out.push(p)
  }
  return out
}

function chevron(tip: Point, from: Point): string {
  const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1
  const dx = (tip.x - from.x) / length
  const dy = (tip.y - from.y) / length
  const bx = tip.x - dx * 7
  const by = tip.y - dy * 7
  return `M ${bx - dy * 5} ${by + dx * 5} L ${tip.x} ${tip.y} L ${bx + dy * 5} ${by - dx * 5}`
}

function finishRoute(edge: LayoutEdge, raw: P[], direction: Direction, loop: boolean): Route {
  const corners = simplify(raw)
  const points = corners.map((p) => (direction === "lr" ? { x: p.a, y: p.c } : { x: p.c, y: p.a }))
  let best = 0
  let length = -1
  for (let i = 1; i < corners.length; i++) {
    const run = corners[i]!.c === corners[i - 1]!.c ? Math.abs(corners[i]!.a - corners[i - 1]!.a) : -1
    if (run >= length) { length = run; best = i }
  }
  const a = points[best - 1] ?? points[0]!
  const b = points[best] ?? points[0]!
  // A stop's loop to itself is shorter than its words, so they go beside the line instead of on it.
  const self = edge.from === edge.to
  const beside = self ? 13 : 0
  const room = self || direction === "tb" ? 150 : Math.max(0, length - 8)
  const label = { x: (a.x + b.x) / 2 + (direction === "tb" ? beside : 0), y: (a.y + b.y) / 2 + (direction === "lr" ? beside : 0) }
  return { id: edge.id, path: roundPath(points), points, label, room, loop, arrow: chevron(points[points.length - 1]!, points[points.length - 2] ?? points[0]!) }
}

export function routeEdges(boxes: Box[], edges: LayoutEdge[], lanes: Map<string, number>, moved: Set<string>, direction: Direction): Route[] {
  const lr = direction === "lr"
  const map = new Map<string, B>(boxes.map((b) => [b.id, lr ? { id: b.id, a: b.x, c: b.y, along: b.width, side: b.height } : { id: b.id, a: b.y, c: b.x, along: b.height, side: b.width }]))
  const all = [...map.values()]
  const rowCentre = new Map<number, number>()
  for (const box of boxes) if (!moved.has(box.id)) rowCentre.set(box.row, map.get(box.id)!.c + map.get(box.id)!.side / 2)
  const pitch = lr ? 104 : 186
  const first = all.length ? Math.min(...all.map((b) => b.c + b.side / 2)) : 0
  const laneAt = (row: number) => rowCentre.get(row) ?? first + row * pitch
  const routes: Route[] = []

  const twins = new Map<string, number>()
  for (const edge of edges.filter((e) => !e.loop)) {
    const from = map.get(edge.from)!
    const to = map.get(edge.to)!
    const s = { a: from.a + from.along, c: from.c + from.side / 2 }
    const t = { a: to.a, c: to.c + to.side / 2 }
    if (t.a < s.a + 16) {
      // Only possible with hand-placed stops: go out, under both and back in.
      const under = Math.max(from.c + from.side, to.c + to.side) + LOOP_GAP
      routes.push(finishRoute(edge, [s, { a: s.a + TURN, c: s.c }, { a: s.a + TURN, c: under }, { a: t.a - TURN, c: under }, { a: t.a - TURN, c: t.c }, t], direction, false))
      continue
    }
    const turn = Math.min(TURN, (t.a - s.a) / 2)
    // A second edge between the same two stops bows above the first, so both can be read and picked.
    const pair = `${edge.from} ${edge.to}`
    const twin = twins.get(pair) ?? 0
    twins.set(pair, twin + 1)
    const lane = !moved.has(edge.from) && !moved.has(edge.to) && lanes.has(edge.id) ? laneAt(lanes.get(edge.id)!) : t.c - twin * 22
    routes.push(finishRoute(edge, [s, { a: s.a + turn, c: s.c }, { a: s.a + turn, c: lane }, { a: t.a - turn, c: lane }, { a: t.a - turn, c: t.c }, t], direction, false))
  }

  // Shorter loops run nearer the stops, so longer ones do not cross them.
  const span = (e: LayoutEdge) => Math.abs(map.get(e.from)!.a - map.get(e.to)!.a)
  const loops = edges.filter((e) => e.loop).sort((x, y) => span(x) - span(y))
  const bottom = Math.max(0, ...all.map((b) => b.c + b.side), ...routes.flatMap((r) => r.points.map((p) => (lr ? p.y : p.x))))
  const covered = (box: B) => all.some((o) => o.id !== box.id && o.c > box.c && o.a < box.a + box.along && o.a + o.along > box.a)
  const out = new Map<string, number>()
  const back = new Map<string, number>()
  loops.forEach((edge, i) => {
    const from = map.get(edge.from)!
    const to = map.get(edge.to)!
    const lane = bottom + LOOP_GAP + i * LOOP_STEP
    const j = out.get(edge.from) ?? 0
    const k = back.get(edge.to) ?? 0
    out.set(edge.from, j + 1)
    back.set(edge.to, k + 1)
    // Straight down when nothing sits below; otherwise through the gap beside the stop.
    const leave: P[] = covered(from)
      ? [{ a: from.a + from.along, c: from.c + from.side * 0.78 }, { a: from.a + from.along + 9 + j * 6, c: from.c + from.side * 0.78 }, { a: from.a + from.along + 9 + j * 6, c: lane }]
      : [{ a: from.a + from.along * 0.68 - j * 18, c: from.c + from.side }, { a: from.a + from.along * 0.68 - j * 18, c: lane }]
    const arrive: P[] = covered(to)
      ? [{ a: to.a - 9 - k * 6, c: lane }, { a: to.a - 9 - k * 6, c: to.c + to.side * 0.78 }, { a: to.a, c: to.c + to.side * 0.78 }]
      : [{ a: to.a + to.along * 0.32 + k * 18, c: lane }, { a: to.a + to.along * 0.32 + k * 18, c: to.c + to.side }]
    routes.push(finishRoute(edge, [...leave, ...arrive], direction, true))
  })
  return routes
}
