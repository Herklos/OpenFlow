import assert from "node:assert/strict"
import { test } from "node:test"
import { costOf } from "../../../src/flow/run/state/cost.ts"
import { readRun, verifyRun } from "../../../src/flow/run/index.ts"
import { finished, project, start } from "./helpers.ts"

const INNER = `version: 1\nnodes:\n  a: { type: agent, provider: fake, prompt: go }\n  b: { type: agent, provider: fake, prompt: go }\nedges: [ a -> b ]\n`
const OUTER = `version: 1
nodes:
  first: { type: agent, provider: fake, prompt: go }
  sub: { type: flow, flow: inner }
  sum: { type: set, values: { first: "{{ nodes.first.cost_usd }}", sub: "{{ nodes.sub.cost_usd }}", run: "{{ run.cost_usd }}", none: "{{ nodes.sum.cost_usd }}" } }
edges: [ first -> sub -> sum ]
`

/** The fake provider reports no usage, so one is added to what it returns. */
function priced(p: ReturnType<typeof project>, usage: object) {
  const run = p.fake.run.bind(p.fake)
  p.fake.run = async (...args) => ({ ...(await run(...args)), usage })
}

test("an expression reads what a node and the run have cost, called runs included", async () => {
  const p = project({ inner: INNER, outer: OUTER })
  priced(p, { cost_usd: 0.1, input_tokens: 10 })
  const engine = await p.engine()
  const id = await start(engine, "outer")
  const run = await finished(engine, id)
  assert.equal(run.status, "succeeded")
  // 0.1 + 0.2 is 0.3 here, not 0.30000000000000004.
  assert.deepEqual(run.nodes.sum!.output, { first: 0.1, sub: 0.2, run: 0.3, none: 0 })
  assert.equal(costOf(run), 0.3)
  assert.equal(run.usage.cost_usd, 0.1, "a run's own usage stays its own")
  assert.equal(costOf(readRun(p.root, id)!), 0.3)
  assert.ok(verifyRun(p.root, id).ok)
})

test("a model without a price adds nothing", async () => {
  const p = project({ inner: INNER, outer: OUTER })
  priced(p, { input_tokens: 10 })
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "outer"))
  assert.deepEqual(run.nodes.sum!.output, { first: 0, sub: 0, run: 0, none: 0 })
  assert.equal(run.called?.input_tokens, 20)
})

test("a called run that goes on after a retry counts once", async () => {
  const p = project({ inner: INNER, outer: OUTER })
  priced(p, { cost_usd: 1 })
  let broken = true
  p.fake.script = (request) => (request.node === "b" && broken ? new Error("down") : "ok")
  const engine = await p.engine()
  const id = await start(engine, "outer")
  assert.equal((await finished(engine, id)).status, "failed")
  broken = false
  const inner = engine.list().find((run) => run.parent?.run === id)!
  const again = await engine.apply({ type: "retry", run: id, node: "sub" } as never)
  assert.ok(again.ok, JSON.stringify(again))
  const run = await finished(engine, id)
  assert.equal(run.status, "succeeded")
  const children = engine.list().filter((one) => one.parent?.run === id)
  const spent = children.reduce((sum, one) => sum + (one.usage.cost_usd ?? 0), 0)
  assert.equal(costOf(run), 1 + spent, `runs ${children.length}, first ${inner.id}`)
})
