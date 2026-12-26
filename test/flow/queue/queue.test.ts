import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { summarize } from "../../../src/flow/web/runs.ts"
import { project, until } from "../host/helpers.ts"
import type { Host } from "../../../src/flow/host/index.ts"

const ASK = `version: 1
one_at_a_time: "{{ inputs.customer }}"
inputs: { customer: { type: string } }
nodes: { ask: { type: human, prompt: "answer {{ inputs.customer }}", options: [ { id: ok } ] } }
`
const PARENT = `version: 1
inputs: { customer: { type: string } }
nodes: { child: { type: flow, flow: ask, inputs: { customer: "{{ inputs.customer }}" } } }
`
const CONFIG = "version: 1\nmax_runs: 1\nproviders: { m: { type: mock } }\n"

async function start(host: Host, flow: string, customer: string) {
  const result = await host.engine.apply({ type: "start", flow, inputs: { customer } })
  assert.ok(result.ok, JSON.stringify(result))
  await host.engine.idle(result.run)
  return result.run!
}

const answer = async (host: Host, run: string) => {
  assert.ok((await host.engine.apply({ type: "decide", run, node: "ask", choice: "ok" })).ok)
}

test("a second run with the same value waits, also across a restart; another value goes on", async (t) => {
  const p = project(t, { ask: ASK }, CONFIG)
  const first = await p.host()
  const a = await start(first, "ask", "ann")
  const b = await start(first, "ask", "ann")
  const other = await start(first, "ask", "bob")
  assert.equal(first.engine.get(a)!.status, "waiting")
  assert.deepEqual([first.engine.get(b)!.status, first.engine.get(b)!.waits_for], ["queued", a])
  assert.equal(summarize(first.engine.get(b)!).waits_for, a)
  // A waiting run holds no place, and nor does one queued behind it.
  assert.equal(first.engine.get(other)!.status, "waiting")
  await first.close()

  const second = await p.host()
  await second.engine.idle(b)
  assert.equal(second.engine.get(b)!.waits_for, a)
  await answer(second, a)
  await second.engine.idle(b)
  assert.deepEqual([second.engine.get(a)!.status, second.engine.get(b)!.status, second.engine.get(b)!.waits_for], ["succeeded", "waiting", undefined])
})

test("it holds across subflows, and a run does not wait for its own parent", async (t) => {
  const own = `version: 1
one_at_a_time: "{{ inputs.customer }}"
inputs: { customer: { type: string } }
nodes: { child: { type: flow, flow: ask, inputs: { customer: "{{ inputs.customer }}" } } }
`
  const p = project(t, { ask: ASK, parent: PARENT, own }, CONFIG)
  const host = await p.host()
  const direct = await start(host, "ask", "ann")
  const parent = await start(host, "parent", "ann")
  const child = p.runs("ask").find((r) => r.parent)!
  assert.deepEqual([child.status, child.waits_for], ["queued", direct])
  assert.equal(host.engine.get(parent)!.status, "waiting")
  await answer(host, direct)
  await until(() => host.engine.get(child.id)!.status === "waiting")
  await answer(host, child.id)
  await host.engine.idle(parent)
  assert.equal(host.engine.get(parent)!.status, "succeeded")
  await start(host, "own", "cyd")
  assert.equal(p.runs("ask").at(-1)!.status, "waiting")
})

test("else: skip does not start the second", async (t) => {
  const skip = ASK.replace(`one_at_a_time: "{{ inputs.customer }}"`, `one_at_a_time: { key: "{{ inputs.customer }}", else: skip }`)
  const p = project(t, { ask: skip, parent: PARENT }, CONFIG)
  const host = await p.host()
  const a = await start(host, "ask", "ann")
  const refused = await host.engine.apply({ type: "start", flow: "ask", inputs: { customer: "ann" } })
  assert.ok(!refused.ok && refused.error === "skipped" && refused.message.includes(a), JSON.stringify(refused))
  const parent = await start(host, "parent", "ann")
  assert.equal(host.engine.get(parent)!.status, "succeeded")
  assert.equal(host.engine.get(parent)!.nodes.child!.output, null)
  await answer(host, a)
  await start(host, "ask", "ann")
})

test("validate reads the value only from the inputs", (t) => {
  const p = project(t, { ask: ASK.replace("inputs.customer }}\"\ninputs", "run.id }}\"\ninputs") })
  assert.match(loadFlows(p.root, loadConfig(p.root).config)[0]!.problems[0]!.message, /sees only `inputs`/)
})
