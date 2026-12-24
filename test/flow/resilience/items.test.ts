// A retried fan-out keeps what succeeded; `allow_failed`; the item in the journal.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { hydrate, journalPath } from "../../../src/flow/run/journal.ts"
import { readEvents } from "../../../src/flow/run/read.ts"
import type { AgentRequest, Json } from "../../../src/flow/types.ts"
import { finished, project, send, start } from "../run/helpers.ts"

const fan = (each: string) => `
version: 1
inputs: { list: { type: json, required: true } }
nodes:
  work: { type: agent, provider: fake, prompt: "{{ item.id }}", for_each: { items: inputs.list, ${each} } }
  after:
    type: set
    values: { failed: "{{ nodes.work.failed }}" }
edges:
  - { from: work, to: after }
`

const items = (...ids: string[]): Json => ids.map((id) => ({ id }))
const asked = (r: AgentRequest) => r.prompt.split("\n")[0]!
const failing = (bad: Set<string>) => (r: AgentRequest) => (bad.has(asked(r)) ? new Error(`no ${asked(r)}`) : `did ${asked(r)}`)

test("retry runs only the items that did not succeed, and --all runs every one", async () => {
  const p = project({ f: fan("max_parallel: 4") })
  const bad = new Set(["b"])
  p.fake.script = failing(bad)
  const e = await p.engine()
  const id = await start(e, "f", { list: items("a", "b", "c") })
  assert.equal((await finished(e, id)).status, "failed")

  bad.clear()
  p.fake.calls.length = 0
  await send(e, { type: "retry", run: id })
  const again = await finished(e, id)
  assert.equal(again.status, "succeeded")
  assert.deepEqual(p.fake.calls.map(asked), ["b"])
  assert.deepEqual(again.nodes.work!.output, [{ text: "did a" }, { text: "did b" }, { text: "did c" }])
  assert.deepEqual(again.nodes.work!.items, { total: 3, done: 3, failed: 0 })
  const second = readEvents(p.root, id).filter((event) => event.type === "node_started" && event.data.node === "work")[1]!
  assert.deepEqual(second.data.kept, { visit: 1, items: [[0, 0], [2, 2]] })
  assert.match(readFileSync(join(p.root, ".flows/runs", id, "nodes/work/2.0/output.json"), "utf8"), /did a/)

  bad.add("c")
  const other = await start(e, "f", { list: items("a", "b", "c") })
  await finished(e, other)
  bad.clear()
  p.fake.calls.length = 0
  await send(e, { type: "retry", run: other, all: true })
  assert.equal((await finished(e, other)).status, "succeeded")
  assert.deepEqual(p.fake.calls.map(asked).sort(), ["a", "b", "c"])
})

test("an item behind a failed need runs on retry, its done neighbours do not", async () => {
  const p = project({ f: fan("key: item.id, needs: item.on, max_parallel: 4") })
  const bad = new Set(["a"])
  p.fake.script = failing(bad)
  const e = await p.engine()
  const list = [{ id: "a", on: [] }, { id: "b", on: ["a"] }, { id: "c", on: [] }]
  const id = await start(e, "f", { list })
  assert.equal((await finished(e, id)).status, "failed")
  bad.clear()
  p.fake.calls.length = 0
  await send(e, { type: "retry", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")
  assert.deepEqual(p.fake.calls.map(asked), ["a", "b"])
})

test("with once, a retry keeps what this run did and leaves out what an earlier run did", async () => {
  const p = project({ f: fan("once: item.id, max_parallel: 4") })
  const bad = new Set<string>()
  p.fake.script = failing(bad)
  const e = await p.engine()
  await finished(e, await start(e, "f", { list: items("old") }))
  bad.add("b")
  const id = await start(e, "f", { list: items("old", "a", "b") })
  assert.equal((await finished(e, id)).status, "failed")
  bad.clear()
  p.fake.calls.length = 0
  await send(e, { type: "retry", run: id })
  const run = await finished(e, id)
  assert.deepEqual(p.fake.calls.map(asked), ["b"])
  assert.deepEqual(run.nodes.work!.output, [{ text: "did a" }, { text: "did b" }])
})

test("allow_failed goes on with null in the failed places, lists them, and retry runs them", async () => {
  const p = project({ f: fan("on_error: continue, allow_failed: true") })
  const bad = new Set(["b"])
  p.fake.script = failing(bad)
  const e = await p.engine()
  const id = await start(e, "f", { list: items("a", "b") })
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.work!.output, [{ text: "did a" }, null])
  assert.deepEqual(run.nodes.work!.failed!.map((f) => [f.index, f.error.message]), [[1, "no b"]])
  assert.equal((run.nodes.after!.output as { failed: Json[] }).failed.length, 1)
  bad.clear()
  p.fake.calls.length = 0
  await send(e, { type: "retry", run: id })
  const again = await finished(e, id)
  assert.deepEqual(p.fake.calls.map(asked), ["b"])
  assert.equal(again.nodes.work!.failed, undefined)
  assert.deepEqual((again.nodes.after!.output as { failed: Json[] }).failed, [])
})

test("each item's attempt carries its value, kept beside the journal when large", async () => {
  const p = project({ f: fan("max_parallel: 1") })
  const e = await p.engine()
  const big = "x".repeat(300 * 1024)
  const id = await start(e, "f", { list: [{ id: "a" }, { id: "b", big }] })
  await finished(e, id)
  const started = readEvents(p.root, id).filter((event) => event.type === "attempt_started")
  assert.deepEqual(started[0]!.data.item, { id: "a" })
  assert.ok((started[1]!.data.item as { $file?: string }).$file)
  assert.ok(readFileSync(journalPath(p.root, id), "utf8").length < 1024 * 1024)
  assert.equal((hydrate(p.root, id, started[1]!).data.item as { big: string }).big, big)
})
