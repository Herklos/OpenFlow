import { test } from "node:test"
import assert from "node:assert/strict"
import { fitView, layoutGraph, NODE_W, NODE_W_TB, rankNodes, zoomAt, type LayoutEdge } from "../../../apps/openflow/src/model/layout.ts"

const edge = (from: string, to: string, loop?: boolean): LayoutEdge => ({ id: `${from}->${to}`, from, to, ...(loop ? { loop: { max: 3 } } : {}) })
const nodes = ["build", "test", "review", "approve"].map((id) => ({ id }))
const edges = [edge("build", "test"), edge("test", "review"), edge("review", "approve"), edge("build", "approve"), edge("test", "build", true), edge("review", "build", true)]

test("ranks follow the longest forward path and ignore loop edges", () => {
  assert.deepEqual(rankNodes(nodes.map((n) => n.id), edges), { build: 0, test: 1, review: 2, approve: 3 })
})

test("a stray cycle does not hang the ranking", () => {
  const ranks = rankNodes(["a", "b"], [edge("a", "b"), edge("b", "a")])
  assert.equal(Object.keys(ranks).length, 2)
})

test("left to right keeps cards apart and draws every edge", () => {
  const layout = layoutGraph(nodes, edges, "lr")
  assert.equal(layout.routes.length, edges.length)
  const x = Object.fromEntries(layout.boxes.map((b) => [b.id, b.x]))
  assert.ok(x.build! + NODE_W < x.test! && x.test! < x.review! && x.review! < x.approve!)
  for (const a of layout.boxes) for (const b of layout.boxes) {
    if (a.id >= b.id) continue
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.id} overlaps ${b.id}`)
  }
})

test("loop edges arc outside the cards and inside the canvas", () => {
  for (const direction of ["lr", "tb"] as const) {
    const layout = layoutGraph(nodes, edges, direction)
    const loops = layout.routes.filter((r) => r.loop)
    assert.equal(loops.length, 2)
    for (const route of loops) {
      const side = direction === "lr" ? route.label.y : route.label.x
      assert.ok(side > Math.max(...layout.boxes.map((b) => (direction === "lr" ? b.y + b.height : b.x + b.width))))
      assert.ok(side < (direction === "lr" ? layout.height : layout.width))
    }
  }
})

test("top to bottom ranks go down with slimmer cards", () => {
  const layout = layoutGraph(nodes, edges, "tb")
  const y = Object.fromEntries(layout.boxes.map((b) => [b.id, b.y]))
  assert.ok(y.build! < y.test! && y.test! < y.review! && y.review! < y.approve!)
  assert.ok(layout.boxes.every((b) => b.width === NODE_W_TB))
})

test("an edge that skips a rank goes around the node in between", () => {
  const layout = layoutGraph([{ id: "a" }, { id: "b" }, { id: "c" }], [edge("a", "b"), edge("b", "c"), edge("a", "c")], "lr")
  const b = layout.boxes.find((box) => box.id === "b")!
  const long = layout.routes.find((r) => r.id === "a->c")!
  assert.ok(long.label.y < b.y || long.label.y > b.y + b.height)
})

test("saved positions are used only when every node has one", () => {
  const all = layoutGraph([{ id: "a", ui: { x: 100, y: 50 } }, { id: "b", ui: { x: 500, y: 250 } }], [edge("a", "b")])
  assert.equal(all.boxes[1]!.x - all.boxes[0]!.x, 400)
  assert.equal(all.boxes[1]!.y - all.boxes[0]!.y, 200)
  const some = layoutGraph([{ id: "a", ui: { x: 100, y: 900 } }, { id: "b" }], [edge("a", "b")])
  assert.equal(some.boxes[0]!.y, some.boxes[1]!.y)
})

test("empty graphs and edges to unknown nodes are harmless", () => {
  assert.equal(layoutGraph([], [], "lr").width, 0)
  assert.equal(layoutGraph([{ id: "a" }], [edge("a", "ghost")], "lr").routes.length, 0)
})

test("fit centres a small graph, never enlarges and stops at the floor", () => {
  assert.deepEqual(fitView({ width: 100, height: 100 }, { width: 300, height: 200 }), { scale: 1, x: 100, y: 50 })
  assert.equal(fitView({ width: 5000, height: 100 }, { width: 300, height: 200 }).scale, 0.55)
})

test("zoom keeps the pointed spot still and is bounded", () => {
  const view = zoomAt({ x: 10, y: 20, scale: 1 }, 2, { x: 110, y: 120 })
  assert.deepEqual(view, { scale: 2, x: -90, y: -80 })
  assert.equal(zoomAt(view, 10, { x: 0, y: 0 }).scale, 2)
})
