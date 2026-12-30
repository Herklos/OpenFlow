import { test } from "node:test"
import assert from "node:assert/strict"
import { fitStage, fitView, layoutGraph, MIN_SCALE, NODE_W, NODE_W_TB, outOfSight, rankNodes, zoomAt, type LayoutEdge } from "../../../apps/openflow/src/model/layout.ts"
import { stripShape } from "../../../apps/openflow/src/model/strip.ts"
import { enter, walk } from "../../../apps/openflow/src/model/walk.ts"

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

test("a saved position moves its own stop and the drawing stays on the canvas", () => {
  const all = layoutGraph([{ id: "a", ui: { x: 100, y: 50 } }, { id: "b", ui: { x: 500, y: 250 } }], [edge("a", "b")])
  assert.equal(all.boxes[1]!.x - all.boxes[0]!.x, 400)
  assert.equal(all.boxes[1]!.y - all.boxes[0]!.y, 200)
  const some = layoutGraph([{ id: "a", ui: { x: -300, y: 900 } }, { id: "b" }], [edge("a", "b")])
  const [a, b] = some.boxes as [(typeof some.boxes)[0], (typeof some.boxes)[0]]
  assert.ok(a.x >= 0 && b.x >= 0 && a.y - b.y === 900 - 28)
  assert.equal(a.x - some.offset.x, -300)
})

test("the main line runs straight and branches take the rows below", () => {
  const ids = ["build", "test", "stuck", "approve"]
  const list: LayoutEdge[] = [edge("build", "test"), edge("test", "approve"), { id: "test->stuck", from: "test", to: "stuck", on: "exhausted" }, edge("stuck", "approve")]
  const layout = layoutGraph(ids.map((id) => ({ id })), list)
  const row = Object.fromEntries(layout.boxes.map((b) => [b.id, b.row]))
  assert.deepEqual([row.build, row.test, row.approve, row.stuck], [0, 0, 0, 1])
})

test("parallel stops keep their file order however they are connected", () => {
  const ids = ["build", "typecheck", "tests", "ask"].map((id) => ({ id }))
  const fork = [edge("build", "typecheck"), edge("build", "tests")]
  for (const list of [fork, [...fork, edge("tests", "ask")], [...fork, edge("tests", "ask"), edge("typecheck", "ask")], [edge("build", "tests"), edge("tests", "ask"), edge("build", "typecheck")]]) {
    const layout = layoutGraph(ids, list)
    const y = Object.fromEntries(layout.boxes.map((b) => [b.id, b.y]))
    assert.ok(y.typecheck! < y.tests!, JSON.stringify(list.map((e) => e.id)))
    assert.equal(y.build, y.typecheck)
  }
})

test("a stop that mostly failures lead to stays below, though one ordinary line reaches it", () => {
  const ids = ["build", "test", "review", "stuck", "approve"].map((id) => ({ id }))
  const fail = (from: string): LayoutEdge => ({ id: `${from}->stuck`, from, to: "stuck", on: "exhausted" })
  const layout = layoutGraph(ids, [edge("build", "test"), edge("test", "review"), fail("build"), fail("test"), edge("review", "stuck"), edge("review", "approve")])
  const row = Object.fromEntries(layout.boxes.map((b) => [b.id, b.row]))
  assert.deepEqual([row.build, row.test, row.review, row.approve, row.stuck], [0, 0, 0, 0, 1])
})

test("a flow too long to fit is shown from its start", () => {
  const view = fitStage({ width: 3000, height: 200 }, { width: 600, height: 600 }, { x: 28, y: 0, width: 224, height: 64 })
  assert.equal(view.x, 0)
})

test("a forty stop flow has no two stops in one place", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `n${i}`)
  const list = ids.slice(1).map((id, i) => edge(`n${Math.floor(i / (i % 3 ? 1 : 2))}`, id))
  for (const direction of ["lr", "tb"] as const) {
    const layout = layoutGraph(ids.map((id) => ({ id })), list, direction)
    assert.equal(new Set(layout.boxes.map((b) => `${b.x},${b.y}`)).size, 40)
    assert.equal(layout.routes.length, list.length)
  }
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

test("a graph too big to read starts at a readable scale on the focus", () => {
  const view = fitStage({ width: 4000, height: 200 }, { width: 800, height: 600 }, { x: 3000, y: 0, width: 200, height: 64 })
  assert.equal(view.scale, 0.8)
  const centre = 3100 * view.scale + view.x
  assert.ok(centre > 0 && centre < 800)
})

test("stops out of sight are counted, and none are when all of it was asked for", () => {
  const boxes = Array.from({ length: 8 }, (_, i) => ({ x: 24 + i * 270, y: 24, width: 216, height: 64 }))
  const [size, frame] = [{ width: 2200, height: 112 }, { width: 1280, height: 732 }]
  assert.equal(outOfSight(boxes, fitStage(size, frame, boxes[0]), frame), 2)
  assert.equal(outOfSight(boxes, fitStage(size, frame, boxes[0], {}, MIN_SCALE), frame), 0)
  // A panel over the right side hides what is under it.
  assert.equal(outOfSight(boxes, fitStage(size, frame, boxes[0], {}, MIN_SCALE), frame, { right: 400 }), 3)
  assert.equal(outOfSight(boxes, { x: 0, y: 0, scale: 1 }, { width: 0, height: 0 }), 0)
})

test("fit keeps clear of what covers the stage", () => {
  const view = fitStage({ width: 100, height: 100 }, { width: 700, height: 500 }, undefined, { right: 300, bottom: 100 })
  assert.deepEqual(view, { scale: 1, x: 150, y: 150 })
})

test("the strip keeps the shape and fits its width", () => {
  const shape = stripShape(nodes, edges, 120)
  assert.equal(shape.height, 48)
  assert.ok(shape.width <= 120 && shape.dots.every((d) => d.y > 0 && d.y < 48 && d.x <= shape.width))
  assert.equal(shape.lines.length, edges.length)
})

test("the arrows start from the picked stop, or from the first of the track", () => {
  const layout = layoutGraph([...nodes].reverse(), edges, "lr")
  assert.equal(enter(layout), "build")
  assert.equal(enter(layout, "review"), "review")
  assert.equal(enter(layout, "gone"), "build")
  assert.equal(walk(layout, edges, "build", "ArrowRight"), "test")
  assert.equal(enter(layoutGraph([], [], "lr")), undefined)
})
