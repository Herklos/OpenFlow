import assert from "node:assert/strict"
import { test } from "node:test"
import type { Live } from "../../../src/flow/run/live.ts"
import { slotsOf } from "../../../src/flow/run/state/world.ts"
import { agent, finished, project, send, start, statuses, until } from "./helpers.ts"

const ASK = "version: 1\nnodes:\n  ask: { type: human, prompt: ok }\n"
const WORK = `version: 1\nnodes:\n  a: ${agent()}\n`

test("a waiting or paused run holds no run slot, and may go over max_runs when it moves again", async () => {
  const p = project({ ask: ASK, work: WORK }, "max_runs: 1\n")
  p.fake.script = () => "hang"
  const engine = await p.engine()
  const waiting = await start(engine, "ask")
  assert.equal((await finished(engine, waiting)).status, "waiting")

  const busy = await start(engine, "work")
  await until(() => p.fake.held.length === 1)
  const queued = await start(engine, "work")
  assert.equal(engine.get(queued)!.status, "queued")

  await send(engine, { type: "pause", run: busy })
  await until(() => p.fake.held.length === 2)
  assert.equal(engine.get(queued)!.status, "running")

  await send(engine, { type: "resume", run: busy })
  await send(engine, { type: "decide", run: waiting, node: "ask", choice: "approve" })
  assert.equal(engine.get(busy)!.status, "running")
  assert.deepEqual(statuses(engine.get(waiting)!), { ask: "succeeded" })
})

test("a retry keeps the first start", async () => {
  const p = project({ work: WORK })
  p.fake.script = (_request, call) => (call === 1 ? new Error("no") : "ok")
  const engine = await p.engine()
  const id = await start(engine, "work")
  const first = await finished(engine, id)
  assert.equal(first.status, "failed")
  await p.clock.advance(60_000)
  await send(engine, { type: "retry", run: id })
  const again = await finished(engine, id)
  assert.equal(again.status, "succeeded")
  assert.equal(again.first_started_at, first.started_at)
  assert.notEqual(again.started_at, first.started_at)
})

test("the runs are counted only for a step that starts something, and once", () => {
  let counted = 0
  const lives = { *[Symbol.iterator]() { counted++ } } as Iterable<Live>
  const slots = slotsOf(lives, {} as Live)
  assert.equal(counted, 0)
  assert.deepEqual([slots.executing, slots.executingHere, slots.activeRuns, counted], [0, 0, 0, 1])
})

test("a list calls more runs than max_runs, and each gives its answer in its place", async () => {
  const p = project({
    many: `version: 1\nnodes:\n  each: { type: flow, flow: one, for_each: { items: "range(120)", max_parallel: 7 }, inputs: { n: "{{ item }}" } }\noutputs: { all: "pluck(nodes.each.output, 'n')" }\n`,
    one: `version: 1\ninputs: { n: { type: number, required: true } }\nnodes:\n  a: { type: set, values: { n: "{{ inputs.n }}" } }\noutputs: { n: nodes.a.output.n }\n`,
  }, "max_runs: 1\n")
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "many"))
  assert.deepEqual(run.outputs, { all: Array.from({ length: 120 }, (_, i) => i) })
  assert.equal(engine.list().length, 121)
})
