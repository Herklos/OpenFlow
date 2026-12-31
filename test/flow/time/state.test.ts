import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { foldRun } from "../../../src/flow/run/fold.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { finished, project, send, start, until } from "../run/helpers.ts"

const kept = (root: string, flow = "f") => JSON.parse(readFileSync(join(root, ".flows", "state", "flows", `${flow}.json`), "utf8"))

const COUNT = `
version: 1
nodes:
  count: { type: set, values: { n: "{{ default(state.n, 0) + 1 }}", day: "{{ today() }}" }, save: [n] }
  ask: { type: human, prompt: "{{ default(state.n, 0) }}" }
edges: [ count -> ask ]
`

test("saved values are read by later runs, pinned in each, and survive a retry", async () => {
  const p = project({ f: COUNT })
  const engine = await p.engine()
  const first = await start(engine, "f")
  const second = await start(engine, "f")
  await engine.idle()
  assert.equal(kept(p.root).values.n, 2)
  const third = await start(engine, "f")
  await engine.idle(third)
  assert.equal(engine.get(third)!.nodes.count!.output!["n" as never], 3)
  // Each run keeps the view it started with.
  assert.equal(engine.get(first)!.nodes.ask!.request!.prompt, "0")
  await send(engine, { type: "cancel", run: second })
  await send(engine, { type: "retry", run: second, node: "count" })
  await engine.idle(second)
  assert.equal(engine.get(second)!.nodes.ask!.request!.prompt, "1")
})

test("the time a node started is journaled, so a later fold gives the same values", async () => {
  const p = project({ f: COUNT })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const events = readEvents(p.root, id)
  assert.equal(events.find((e) => e.type === "node_started")!.data.now, "2026-01-01T00:00:00.000Z")
  // A 0.15 journal has no `now`.
  const old = events.map((e) => ({ ...e, data: { ...e.data, now: undefined } }))
  assert.deepEqual(foldRun(old).nodes.count!.output, foldRun(events).nodes.count!.output)
})

const ONCE = `
version: 1
inputs: { list: { type: json, required: true }, bad: { type: string, default: none } }
nodes:
  work:
    type: script
    sandbox: false
    run: test {{ item }} != {{ inputs.bad }}
    for_each: { items: inputs.list, once: item }
`

test("once leaves out what an earlier run finished, and only that", async () => {
  const p = project({ f: ONCE })
  const engine = await p.engine()
  const failed = await finished(engine, await start(engine, "f", { list: ["a", "b"], bad: "b" }))
  assert.equal(failed.status, "failed")
  assert.deepEqual(kept(p.root).done.work.map((d: { key: string }) => d.key), ['"a"'])
  const next = await finished(engine, await start(engine, "f", { list: ["a", "b", "c", "c"] }))
  assert.equal(next.status, "succeeded")
  assert.deepEqual(next.nodes.work!.items, { total: 2, done: 2, failed: 0 })
  const none = await finished(engine, await start(engine, "f", { list: ["a", "b", "c"] }))
  assert.equal(none.status, "succeeded")
  assert.deepEqual(none.nodes.work!.output, [])
})

test("two runs ending together lose nothing", async () => {
  const p = project({ f: ONCE })
  const engine = await p.engine()
  const ids = [await start(engine, "f", { list: ["a", "b"] }), await start(engine, "f", { list: ["c", "d"] })]
  for (const id of ids) await engine.idle(id)
  assert.deepEqual(kept(p.root).done.work.map((d: { key: string }) => d.key).sort(), ['"a"', '"b"', '"c"', '"d"'])
})

const ASKED = `
version: 1
inputs: { list: { type: json, required: true } }
nodes:
  ask: { type: human, prompt: "{{ item.id }}?", for_each: { items: inputs.list, once: item.id, key: item.id, needs: item.needs } }
`
const items = (...ids: string[]) => ids.map((id) => ({ id: id[0]!, needs: id.slice(2) ? [id.slice(2)] : [] }))
const asked = (engine: Awaited<ReturnType<ReturnType<typeof project>["engine"]>>, id: string) => engine.get(id)!.nodes.ask!.items?.total ?? 0

test("once leaves out what a run that has not ended is still at, and takes it up when that run is cancelled", async () => {
  const p = project({ f: ASKED })
  const engine = await p.engine()
  const first = await start(engine, "f", { list: items("a", "b") })
  await engine.idle()
  const second = await start(engine, "f", { list: items("a", "b", "c") })
  await engine.idle()
  assert.equal(asked(engine, second), 1)
  // An item that needs one of a run at work waits with it.
  const third = await start(engine, "f", { list: items("a", "d>a", "e") })
  await engine.idle()
  assert.equal(asked(engine, third), 1)
  await send(engine, { type: "cancel", run: first })
  const fourth = await start(engine, "f", { list: items("a", "b", "c") })
  await engine.idle()
  assert.equal(asked(engine, fourth), 2)
})

test("a start that one_at_a_time skipped is not done for once", async () => {
  const p = project({
    f: `version: 1\nnodes:\n  call: { type: flow, flow: child, for_each: { items: "['a']", once: item }, inputs: { of: "{{ item }}" } }\n`,
    child: `version: 1\ninputs: { of: { type: string } }\none_at_a_time: { key: "{{ inputs.of }}", else: skip }\nnodes:\n  ask: { type: human, prompt: "?" }\n`,
  })
  const engine = await p.engine()
  const alone = await start(engine, "child", { of: "a" })
  await engine.idle()
  assert.equal((await finished(engine, await start(engine, "f"))).status, "succeeded")
  await send(engine, { type: "cancel", run: alone })
  const next = await start(engine, "f")
  await engine.idle()
  assert.equal(engine.get(next)!.nodes.call!.items!.total, 1)
})

test("an item that waits for its next try is still taken, and free once the tries are used up", async () => {
  const p = project({ f: `
version: 1
inputs: { list: { type: json, required: true }, bad: { type: string, default: none } }
nodes:
  work:
    type: script
    sandbox: false
    run: test {{ item }} != {{ inputs.bad }}
    retry: { max: 1, delay: 1h }
    for_each: { items: inputs.list, once: item, on_error: continue }
  hold: { type: human, prompt: "?" }
` })
  const engine = await p.engine()
  const first = await start(engine, "f", { list: ["a", "b"], bad: "b" })
  await until(() => engine.get(first)!.nodes.work!.attempts.filter((a) => a.ended_at).length === 2)
  const second = await start(engine, "f", { list: ["a", "b"] })
  await until(() => engine.get(second)!.nodes.work!.status === "succeeded")
  assert.equal(engine.get(second)!.nodes.work!.items!.total, 0)
  await p.clock.advance(3_600_000)
  await until(() => engine.get(first)!.nodes.work!.status === "failed")
  const third = await start(engine, "f", { list: ["a", "b"] })
  await until(() => engine.get(third)!.nodes.work!.status === "succeeded")
  assert.equal(engine.get(third)!.nodes.work!.items!.total, 1)
})
