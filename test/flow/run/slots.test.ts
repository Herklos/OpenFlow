import assert from "node:assert/strict"
import { test } from "node:test"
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
