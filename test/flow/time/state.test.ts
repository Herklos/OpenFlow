import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { foldRun } from "../../../src/flow/run/fold.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { finished, project, send, start } from "../run/helpers.ts"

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
