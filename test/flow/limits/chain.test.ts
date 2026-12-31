// `limits.chain_cost_usd`: one limit for a run and all the runs that triggers start after it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import type { Engine } from "../../../src/flow/run/index.ts"
import { agent, finished, project, send, start, until, type Fake } from "../run/helpers.ts"
import { one, paid } from "./stop-helpers.ts"

const LIMIT = "limits: { chain_cost_usd: 2 }\n"
const FLOW = `version: 1\nnodes:\n  a: ${agent()}\n`
const CALLS = `version: 1\nnodes:\n  sub: { type: flow, flow: f }\n`
/** Two calls, one after the other. */
const TWO = `version: 1\nnodes:\n  a: ${agent()}\n  b: ${agent()}\nedges: [ a -> b ]\n`

/** Every call of the fake costs a dollar. */
function dollars(fake: Fake) {
  const run = fake.run.bind(fake)
  fake.run = async (...args) => ({ ...(await run(...args)), usage: { cost_usd: 1 } })
}

/** As a trigger starts it: `after` names the run before it, `root` the first of the chain. */
async function next(engine: Engine, flow: string, after: string, root = after): Promise<string> {
  const result = await engine.apply({ type: "start", flow, inputs: {}, trigger: "flow", cause: { run: after, depth: 1, ...(root === after ? {} : { root }) } } as never)
  assert.ok(result.ok, JSON.stringify(result))
  return result.run!
}
const settled = async (engine: Engine, id: string) => { await engine.idle(id); return engine.get(id)! }

test("the run that would go past the limit of its chain pauses, and a yes is for the whole chain", async () => {
  const p = project({ f: FLOW, calls: CALLS }, LIMIT)
  dollars(p.fake)
  const e = await p.engine()
  const first = await start(e, "calls")
  assert.equal((await finished(e, first)).status, "succeeded")
  const second = await next(e, "f", first)
  assert.equal((await finished(e, second)).status, "succeeded")
  // $2 are spent, one of them by a called run.
  const third = await next(e, "calls", second, first)
  const held = await settled(e, third)
  assert.equal(held.status, "paused")
  assert.equal(held.pause!.reason, "budget")
  assert.equal(held.pause!.message, `spent $2.00 in the chain that began with run ${first}, the limit of a chain is $2.00; resume to allow the whole chain as much again`)
  assert.equal(p.fake.calls.length, 2)

  // Another chain has its own count.
  assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")

  await send(e, { type: "resume", run: third })
  assert.equal((await finished(e, third)).status, "succeeded")
  assert.equal((await finished(e, await next(e, "f", third, first))).status, "succeeded", "the second dollar of the new allowance")
  assert.equal((await settled(e, await next(e, "f", third, first))).status, "paused")
})

test("runs of a chain that wait side by side go on with one yes, after a restart too", async () => {
  const p = project({ f: FLOW, two: TWO }, LIMIT)
  dollars(p.fake)
  const e = await p.engine()
  const first = await start(e, "two")
  await finished(e, first)
  const waiting = [await next(e, "f", first), await next(e, "f", first)]
  const owned = await next(e, "f", first)
  for (const id of [...waiting, owned]) assert.equal((await settled(e, id)).status, "paused")
  await send(e, { type: "pause", run: owned })
  await e.close()

  const again = await p.engine()
  for (const id of waiting) assert.equal((await settled(again, id)).status, "paused", "a restart allows nothing")
  await send(again, { type: "resume", run: waiting[0]! })
  for (const id of waiting) assert.equal((await finished(again, id)).status, "succeeded")
  assert.deepEqual((await settled(again, owned)).pause, { reason: "owner" }, "what a person paused stays paused")
  assert.equal(p.fake.calls.length, 4)
})

test("without the limit a chain is not held", async () => {
  const p = project({ f: FLOW, two: TWO }, "limits: { run_cost_usd: 3 }\n")
  dollars(p.fake)
  const e = await p.engine()
  const first = await start(e, "two")
  await finished(e, first)
  for (let i = 0; i < 4; i++) assert.equal((await finished(e, await next(e, "f", first))).status, "succeeded")
})

test("a call at work is stopped when it takes the chain over, and goes on in its session", async () => {
  const p = paid({ f: one("", "") }, LIMIT)
  const e = await p.open()
  const first = await start(e, "f")
  const before = await p.called(1)
  before.use(1.5)
  before.end()
  await finished(e, first)
  const second = await next(e, "f", first)
  const call = await p.called(2)
  call.use(0.4)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(call.signal.aborted, false)
  call.use(0.75, "read notes.md")
  await until(() => e.get(second)!.status === "paused")
  assert.equal(call.signal.aborted, true)
  assert.match(e.get(second)!.pause!.message!, /spent \$2\.25 in the chain that began with run .*the limit of a chain is \$2\.00: stopped work, which was at "read notes\.md"; resume to allow the whole chain as much again/)
  await e.idle(second)
  await send(e, { type: "resume", run: second })
  const more = await p.called(3)
  assert.equal(more.session, call.session ?? "s2")
  more.use(1)
  more.end()
  assert.equal((await finished(e, second)).status, "succeeded")
})

test("a run that ended, was counted and goes on after a retry counts all it has used", async () => {
  const p = project({ f: FLOW, two: TWO, calls: CALLS.replace("flow: f", "flow: two") }, "limits: { chain_cost_usd: 4 }\n")
  dollars(p.fake)
  let broken = true
  p.fake.script = (request) => (request.node === "b" && broken ? new Error("down") : "ok")
  const e = await p.engine()
  const first = await start(e, "calls")
  assert.equal((await finished(e, first)).status, "failed")
  // This one counts what the first has used: $1.
  assert.equal((await finished(e, await next(e, "f", first))).status, "succeeded")
  broken = false
  await send(e, { type: "retry", run: first })
  assert.equal((await finished(e, first)).status, "succeeded")
  assert.equal((await finished(e, await next(e, "f", first))).status, "succeeded")
  const held = await settled(e, await next(e, "f", first))
  assert.equal(held.status, "paused")
  assert.match(held.pause!.message!, /spent \$4\.00/)
})

test("the limit is an amount", () => {
  const p = project({}, "limits: { chain_cost_usd: 0 }\n")
  assert.deepEqual(loadConfig(p.root).problems.map((x) => x.path), ["limits.chain_cost_usd"])
})
