import assert from "node:assert/strict"
import { test } from "node:test"
import { CALENDAR } from "../../../src/flow/calendar/work.ts"
import { asked, askedLine, upTo } from "../../../src/flow/run/state/due.ts"
import { ZONE } from "../../../src/flow/time/zone.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { project, send, start } from "../run/helpers.ts"

const HOUR = 3_600_000
const ASK = `
version: 1
nodes:
  ask: { type: human, prompt: "ok?", assignee: "{{ 'ana' }}", due: 2d, remind: 1d, on_due: reject }
  done: { type: set, values: { by: "{{ nodes.ask.output.by }}" } }
edges: [ ask -> done ]
`
const count = (root: string, id: string, type: string) => readEvents(root, id).filter((e) => e.type === type).length

test("a reminder and a due date fire once each, across restarts", async () => {
  const p = project({ f: ASK })
  let engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.equal(engine.needs()[0]!.request.assignee, "ana")
  assert.equal(engine.needs()[0]!.request.due, "2026-01-03T00:00:00.000Z")
  await p.clock.advance(25 * HOUR)
  assert.equal(count(p.root, id, "node_reminded"), 1)
  await engine.close()
  engine = await p.engine()
  await p.clock.advance(HOUR)
  assert.equal(count(p.root, id, "node_reminded"), 1)
  await engine.close()
  p.clock.time += 72 * HOUR
  engine = await p.engine()
  await engine.idle(id)
  const run = engine.get(id)!
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.outputs, { done: { by: "due" } })
  assert.equal(count(p.root, id, "node_decided"), 1)
})

test("an answer just before the date wins; after it, it is told that the date passed", async () => {
  const p = project({ f: ASK })
  const engine = await p.engine()
  const early = await start(engine, "f")
  await engine.idle(early)
  p.clock.time += 49 * HOUR
  await send(engine, { type: "decide", run: early, node: "ask", choice: "approve" })
  assert.equal(engine.get(early)!.nodes.ask!.output!["by" as never], "owner")

  const p2 = project({ f: ASK.replace("edges: [ ask -> done ]", "  hold: { type: human, prompt: later }\nedges: [ ask -> done -> hold ]") })
  const other = await p2.engine()
  const late = await start(other, "f")
  await other.idle(late)
  await p2.clock.advance(49 * HOUR)
  await other.idle(late)
  const answer = await other.apply({ type: "decide", run: late, node: "ask", choice: "approve" })
  assert.equal(answer.ok, false)
  assert.match((answer as { message: string }).message, /due date of "ask" passed first: "reject"/)
})

test("without on_due the question stays open", async () => {
  const p = project({ f: "version: 1\nnodes:\n  ask: { type: human, prompt: ok, due: '2026-01-02' }\n" })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await p.clock.advance(100 * HOUR)
  assert.equal(engine.get(id)!.status, "waiting")
})

test("wait.until goes on at the date, and at once when it has passed", async () => {
  const p = project({ f: "version: 1\ninputs: { at: { type: string, required: true } }\nnodes:\n  w: { type: wait, until: \"{{ inputs.at }}\" }\n" })
  const engine = await p.engine()
  const past = await start(engine, "f", { at: "2020-01-01" })
  await engine.idle(past)
  assert.equal(engine.get(past)!.status, "succeeded")
  const later = await start(engine, "f", { at: "2026-01-01T03:00:00Z" })
  await p.clock.advance(2 * HOUR)
  assert.equal(engine.get(later)!.status, "waiting")
  await p.clock.advance(HOUR)
  assert.equal(engine.get(later)!.status, "succeeded")
  const wrong = await start(engine, "f", { at: "soon" })
  await engine.idle(wrong)
  assert.match(engine.get(wrong)!.error!.message, /until is not a date/)
})

test("`4wh` is pinned to the run, for a due date, a reminder and `up_to`, over a weekend and a holiday", () => {
  const calendar = { days: [1, 2, 3, 4, 5], holidays: ["2026-03-09"], hours: [540, 1080] as [number, number] }
  const scope = { [CALENDAR]: calendar, [ZONE]: "Europe/Paris" } as never
  const request = asked({ due: "4wh", remind: "{{ '1wh' }}" }, scope, "2026-03-06T15:00:00.000Z")
  assert.equal(request.due, "2026-03-10T10:00:00.000Z")
  assert.equal(request.remind, "2026-03-06T16:00:00.000Z")
  assert.equal(upTo({ up_to: "2wh" } as never, scope, new Date("2026-03-07T09:00:00Z")), "2026-03-10T10:00:00.000Z")
})

test("the line of a question names those it keeps out, and not the owner or an empty name", () => {
  const line = (except: string) => askedLine({ prompt: "ok?", options: [], fields: {}, since: "2026-01-01T00:00:00Z", kind: "human", except })
  assert.equal(line("ana, "), "not ana")
  assert.equal(line("ana, ana, ben"), "not ana, ben")
  assert.equal(line("owner, "), "")
})
