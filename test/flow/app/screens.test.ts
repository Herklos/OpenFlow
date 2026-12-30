import { test } from "node:test"
import assert from "node:assert/strict"
import { findEntries } from "../../../apps/openflow/src/model/goto.ts"
import { layoutGraph } from "../../../apps/openflow/src/model/layout.ts"
import { barBox, byKind, cardElapsed, cardNeeds, domainLinks, firstColumn, flowTabs, linkText, nodeMark, problemsFirst, splitNeeds, stackLoose, ticks, timeAxis } from "../../../apps/openflow/src/views/model/screens.ts"
import type { ConnectorItem, NeedItem, ScreenCard } from "../../../src/flow/web/contract.ts"

const card = (extra: Partial<ScreenCard> = {}): ScreenCard => ({
  run: "r1", flow: "ship", status: "succeeded", trigger: "manual", active: [], active_count: 0, waiting: false, created_at: "2026-01-01T10:00:00Z", ...extra,
})
const need = (run: string, node = "ask") => ({ run, flow: "ship", node, request: {} }) as NeedItem

test("a flow page offers its declared screens, without its own graph", () => {
  const tabs = flowTabs("ship", [{ id: "graph", type: "graph" }, { id: "q", type: "board" }, { id: "other", type: "graph", flow: "notes", title: "Notes" }])
  assert.deepEqual(tabs.map((t) => [t.id, t.title]), [["q", "Board"], ["other", "Notes"]])
  assert.deepEqual(flowTabs("ship", undefined), [])
})

test("a waiting card finds its requests, those of child runs included", () => {
  const needs = [need("r1"), need("child"), need("elsewhere")]
  const waiting = card({ waiting: true, active: [{ run: "child", node: "ask", title: "Ask", status: "waiting" }] })
  assert.deepEqual(cardNeeds(waiting, needs).map((n) => n.run), ["r1", "child"])
  assert.deepEqual(cardNeeds(card(), needs), [])
})

test("a screen's waiting requests are picked out of all of them", () => {
  const { asked, paused } = splitNeeds([{ kind: "human", run: "r1", flow: "ship", node: "ask", since: "" }, { kind: "paused", run: "r2", flow: "ship", since: "" }], [need("r1"), need("r9")])
  assert.deepEqual([asked.map((n) => n.run), paused.map((n) => n.run)], [["r1"], ["r2"]])
})

test("a phone opens the column that needs a person, else the first with cards", () => {
  const column = (id: string, cards: ScreenCard[]) => ({ id, cards })
  assert.equal(firstColumn([column("a", []), column("b", [card()]), column("c", [card({ waiting: true })])]), "c")
  assert.equal(firstColumn([column("a", []), column("b", [card()])]), "b")
  assert.equal(firstColumn([column("a", [])]), "a")
})

test("time keeps counting on a card until the run has ended", () => {
  const now = Date.parse("2026-01-01T10:05:00Z")
  assert.equal(cardElapsed(card({ status: "running", started_at: "2026-01-01T10:00:00Z", duration_ms: 1000 }), now), "5m")
  assert.equal(cardElapsed(card({ duration_ms: 3000, started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T10:00:03Z" }), now), "3s")
})

test("the time axis narrows to the runs, and bars stay inside it", () => {
  const bars = [card({ started_at: "2026-01-01T09:00:00Z", ended_at: "2026-01-01T09:30:00Z" }), card({ status: "running", started_at: "2026-01-01T09:45:00Z" })]
  const axis = timeAxis(bars, "2025-12-25T10:00:00Z", "2026-01-01T10:00:00Z")
  assert.ok(axis.start > Date.parse("2026-01-01T08:00:00Z") && axis.start < Date.parse("2026-01-01T09:00:00Z"))
  const [done, running] = bars.map((bar) => barBox(bar, axis))
  assert.ok(done!.left > 0 && done!.left + done!.width < running!.left)
  assert.ok(running!.left + running!.width < 100)
  const marks = ticks(axis)
  assert.ok(marks.length > 1 && marks.length <= 6)
  assert.ok(marks.every((tick) => tick.at >= 0 && tick.at <= 100))
  // A window that starts after the earliest run cuts its bar at the edge.
  assert.equal(barBox(bars[0]!, timeAxis(bars, "2026-01-01T09:15:00Z", "2026-01-01T10:00:00Z")).left, 0)
})

test("an edge that closes a circle of flows runs back as a siding", () => {
  const edge = (from: string, to: string) => ({ from, to, kind: "trigger" as const, on: "failed", count: 0 })
  const links = domainLinks(["b", "a", "c"], [edge("b", "a"), edge("a", "b"), edge("c", "b"), edge("c", "c")])
  // It starts at c, which nothing else leads into, so the edge back to b is the siding.
  assert.deepEqual(links.map((l) => l.loop), [false, true, false, true])
})

test("track says what connects two flows in a few letters", () => {
  assert.equal(linkText({ from: "a", to: "b", kind: "call", count: 0 }), "calls")
  assert.equal(linkText({ from: "a", to: "b", kind: "call", count: 3 }), "calls 3x")
  assert.equal(linkText({ from: "a", to: "b", kind: "trigger", on: "failed", count: 0 }), "on fail")
  assert.equal(linkText({ from: "a", to: "b", kind: "trigger", on: "finished", count: 1 }), "then 1x")
  assert.equal(linkText({ from: "a", to: "b", kind: "record", records: ["task", "story"], count: 2 }), "via task, story 2x")
})

test("flows nothing links to are stacked under the drawing on a narrow screen", () => {
  const drawn = layoutGraph([{ id: "a" }, { id: "b" }], [{ id: "a-b", from: "a", to: "b" }], "tb")
  const stacked = stackLoose(drawn, ["x", "y"], { width: 168, height: 64, gap: 24, margin: 28 })
  const [x, y] = stacked.boxes.slice(2)
  assert.ok(x!.y >= drawn.height - 28 && y!.y > x!.y + x!.height)
  assert.equal(stacked.width, drawn.width)
  assert.equal(stackLoose(drawn, [], { width: 168, height: 64, gap: 24, margin: 28 }), drawn)
})

test("a stop says first that someone is waiting, then what runs, then what failed", () => {
  assert.equal(nodeMark({ active: 1, waiting: 2, failed: 1 })?.text, "2 waiting")
  assert.equal(nodeMark({ active: 1, waiting: 0, failed: 1 })?.text, "1 running")
  assert.equal(nodeMark({ active: 0, waiting: 0, failed: 0 }), undefined)
})

test("what is wrong comes first", () => {
  const item = (kind: ConnectorItem["kind"], name: string, state: ConnectorItem["state"]): ConnectorItem => ({ kind, name, state, nodes: [] })
  assert.deepEqual(problemsFirst([{ state: "ok" }, { state: "problem" }, { state: "missing" }] as const as { state: ConnectorItem["state"] }[]).map((i) => i.state), ["missing", "problem", "ok"])
  const groups = byKind([item("provider", "mock", "ok"), item("script", "b", "ok"), item("script", "a", "missing")])
  assert.deepEqual(groups.map((g) => [g.kind, g.items.map((i) => i.name)]), [["script", ["a", "b"]], ["provider", ["mock"]]])
})

test("go to lists domains between actions and flows", () => {
  const entries = [{ id: "f", label: "Ship", group: "Flows" as const }, { id: "d", label: "Ship room: Board", group: "Domains" as const }]
  assert.deepEqual(findEntries(entries, "ship").map((e) => e.id), ["d", "f"])
})
