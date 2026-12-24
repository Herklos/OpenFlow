import assert from "node:assert/strict"
import { test } from "node:test"
import { buildAxis, ticks } from "../../../apps/openflow/src/replay/model/axis.ts"
import { Replayer, stateAt } from "../../../apps/openflow/src/replay/model/state.ts"
import { buildTimeline, eventAt, type Timeline } from "../../../apps/openflow/src/replay/model/timeline.ts"
import { position, sentence, span } from "../../../apps/openflow/src/replay/model/words.ts"
import { foldRun } from "../../../src/flow/run/index.ts"
import { agent, HOUR, journal, project, send, start, until } from "./helpers.ts"

const lane = (line: Timeline, node: string) => line.lanes.find((l) => l.node === node)!
const bars = (line: Timeline, node: string, kind = "attempt") => lane(line, node).bars.filter((b) => b.kind === kind)

/** Every position must give what folding that prefix gives, and nothing returned may change later. */
function matchesFold(events: ReturnType<typeof journal>) {
  const replayer = new Replayer(events)
  const kept: [number, string][] = []
  for (let i = 0; i < events.length; i++) {
    const state = replayer.stateAt(i)
    assert.deepEqual(state, { ...foldRun(events.slice(0, i + 1)), id: state.id }, `at event ${i}`)
    kept.push([i, JSON.stringify(state)])
  }
  for (const [i, text] of kept) assert.equal(JSON.stringify(replayer.stateAt(i)), text)
}

function monotone(line: Timeline) {
  const axis = buildAxis(line)
  let before = -1
  for (let i = 0; i <= 400; i++) {
    const time = line.start + ((axis.end - line.start) * i) / 400
    const x = axis.toX(time)
    assert.ok(x >= before && x >= 0 && x <= 1)
    assert.ok(Math.abs(axis.toT(x) - time) < 1, `${time} comes back from ${x}`)
    before = x
  }
  return axis
}

test("a loop: a lane per stop in starting order, a bar per visit and a marker where work went back", async () => {
  const p = project({
    f: `
version: 1
nodes:
  build: ${agent()}
  review: { type: agent, provider: fake, prompt: "review", output: { type: object, required: [ok], properties: { ok: { type: boolean } } } }
  ship: { type: set, values: {} }
edges:
  - build -> review
  - { from: review, to: build, when: "!output.ok", loop: { max: 3 } }
  - { from: review, to: ship, when: "output.ok" }
`,
  })
  let reviews = 0
  p.fake.script = (r) => (r.node === "review" ? JSON.stringify({ ok: ++reviews > 1 }) : "hang")
  const e = await p.engine()
  const id = await start(e, "f")
  for (let visit = 0; visit < 2; visit++) {
    await until(() => p.fake.held.some((h) => h.node === "build" && !h.signal.aborted))
    await p.clock.advance(60_000)
    p.fake.release("build")
  }
  await e.idle(id)
  const events = journal(p.root, id)
  const line = buildTimeline(events)!
  assert.deepEqual(line.lanes.map((l) => l.node), ["build", "review", "ship"])
  assert.deepEqual(bars(line, "build").map((b) => [b.visit, b.status, b.end - b.start]), [[1, "succeeded", 60_000], [2, "succeeded", 60_000]])
  const loops = line.markers.filter((m) => m.kind === "loop")
  assert.deepEqual(loops.map((m) => [m.node, m.to]), [["review", "build"]])
  assert.equal(sentence(events[loops[0]!.event]!, (n) => n), "review sent the work back")
  assert.equal(position(line.start, line.start + 1000, line.start + 34_000), "at 0:01 of 0:34")
  assert.equal(position(0, 252_000, 7_509_000), "at 4:12 of 2:05:09")
  assert.equal(line.going, false)
  assert.equal(line.working.length, events.length)
  monotone(line)
  matchesFold(events)
})

test("for_each and retries: items side by side on their own rows, attempts in order with failures marked", async () => {
  const p = project({
    f: `
version: 1
nodes:
  each: { type: agent, provider: fake, prompt: "{{ item }}", for_each: { items: "['a', 'b', 'c']", max_parallel: 3 }, retry: { max: 1, delay_ms: 1000 } }
`,
  })
  p.fake.script = (r, call) => (r.prompt.startsWith("b") && call < 4 ? new Error("no") : "hang")
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length === 2 && e.get(id)!.nodes.each!.attempts.some((a) => a.status === "failed"))
  await p.clock.advance(5000)
  await until(() => p.fake.held.length === 3)
  await p.clock.advance(5000)
  for (let i = 0; i < 3; i++) p.fake.release("each")
  await e.idle(id)
  const events = journal(p.root, id)
  const line = buildTimeline(events)!
  const all = bars(line, "each")
  assert.equal(all.length, 4)
  assert.equal(lane(line, "each").rows, 3)
  assert.deepEqual(all.filter((b) => b.index === 1).map((b) => [b.attempt, b.status]), [[1, "failed"], [2, "succeeded"]])
  assert.equal(line.markers.filter((m) => m.kind === "failure").length, 1)
  monotone(line)
  matchesFold(events)
})

const ASK = `
version: 1
nodes:
  draft: ${agent()}
  ask: { type: human, prompt: "Ship it?" }
edges: [draft -> ask]
`

test("a night waiting for a person is a break, and the decision is marked", async () => {
  const p = project({ f: ASK })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length)
  await p.clock.advance(120_000)
  p.fake.release("draft")
  await until(() => e.get(id)!.status === "waiting")
  await p.clock.advance(9 * HOUR)
  await send(e, { type: "decide", run: id, node: "ask", choice: "approve" })
  await e.idle(id)
  const events = journal(p.root, id)
  const line = buildTimeline(events)!
  const wait = bars(line, "ask", "wait")[0]!
  assert.equal(wait.end - wait.start, 9 * HOUR)
  assert.equal(wait.status, "succeeded")
  const axis = monotone(line)
  assert.equal(axis.breaks.length, 1)
  assert.equal(span(axis.breaks[0]!.t1 - axis.breaks[0]!.t0), "9 h")
  assert.ok(axis.toX(wait.start) > 0.85, "the two minutes of work fill the line")
  assert.ok(axis.breaks[0]!.x1 - axis.breaks[0]!.x0 < 0.1)
  assert.deepEqual(line.markers.map((m) => m.kind), ["decision"])
  const decided = events[line.markers[0]!.event]!
  assert.equal(sentence(decided, (n) => n, () => "Approve"), "ask: Approve")
  const finished = events.find((ev) => ev.type === "node_finished" && (ev.data as { node: string }).node === "ask")!
  assert.equal(sentence(finished, (n) => n, (_, choice) => (choice === undefined || choice === "approve" ? "Approve" : choice)), "ask: Approve")
  for (const t of ticks(axis, 0.1)) assert.ok(t.x >= 0 && t.x <= 1)
  matchesFold(events)
})

test("a run still going: open bars reach now, and a long wait at the end stays squeezed", async () => {
  const p = project({ f: ASK })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length)
  const now = p.clock.time + 90_000
  const working = buildTimeline(journal(p.root, id), now)!
  assert.equal(working.going, true)
  assert.equal(working.end, now)
  assert.deepEqual(bars(working, "draft").map((b) => [b.open, b.status, b.end]), [[true, "running", now]])
  assert.equal(buildAxis(working).breaks.length, 0, "work in progress is never squeezed")
  await p.clock.advance(90_000)
  p.fake.release("draft")
  await until(() => e.get(id)!.status === "waiting")
  const waiting = buildTimeline(journal(p.root, id), p.clock.time + 5 * HOUR)!
  assert.equal(bars(waiting, "ask", "wait")[0]!.open, true)
  assert.equal(monotone(waiting).breaks.length, 1)
})

test("a branch cancelled by a failure ends its bar as cancelled", async () => {
  const p = project({
    f: `
version: 1
nodes:
  slow: ${agent()}
  bad: ${agent()}
`,
  })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length === 2)
  await p.clock.advance(3000)
  p.fake.release("bad", new Error("broke"))
  await e.idle(id)
  const events = journal(p.root, id)
  const line = buildTimeline(events)!
  assert.equal(bars(line, "slow")[0]!.status, "cancelled")
  assert.equal(bars(line, "slow")[0]!.open, false)
  assert.equal(bars(line, "bad")[0]!.status, "failed")
  matchesFold(events)
})

test("a list cut short still draws; one without its start draws nothing", async () => {
  const p = project({ f: ASK })
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => e.get(id)!.status === "waiting")
  const events = journal(p.root, id)
  for (let n = 1; n <= events.length; n++) {
    const line = buildTimeline(events.slice(0, n), p.clock.time)!
    monotone(line)
  }
  assert.equal(buildTimeline(events.slice(1)), undefined)
  assert.equal(buildTimeline([]), undefined)
  assert.throws(() => stateAt(events.slice(1), 0))
  assert.equal(stateAt(events, 9999).status, "waiting")
  assert.equal(stateAt(events, -5).status, "queued")
  const grown = new Replayer(events.slice(0, 3))
  grown.append(events)
  grown.append(events.slice(2))
  assert.equal(grown.events.length, events.length)
  assert.equal(eventAt([1, 5, 5, 9], 5), 2)
})
