// A second engine on the same journals.
import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { foldRun, readEvents, readRun, verifyRun } from "../../../src/flow/run/index.ts"
import { agent, finished, project, send, start, until } from "./helpers.ts"

const chain = (rest = "") => `
version: 1
nodes:
  a: ${agent()}
  b: ${agent(rest)}
edges: [a -> b]
`

test("an agent node cut off by a restart runs again without spending a retry", async () => {
  const p = project({ f: chain() })
  p.fake.script = (r, call) => (r.node === "b" && call === 1 ? "hang" : "ok")
  const first = await p.engine()
  const id = await start(first, "f")
  await until(() => p.fake.held.length === 1)
  await first.close()
  assert.equal(p.fake.held[0]!.signal.aborted, true)
  assert.equal(readRun(p.root, id)!.nodes.b!.status, "running")
  const second = await p.engine()
  const run = await finished(second, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.b!.attempts.map((a) => a.status), ["interrupted", "succeeded"])
  assert.equal(p.fake.calls.filter((c) => c.node === "a").length, 1)
})

test("on_interrupt ask waits for a person; fail fails the node; script asks by default", async () => {
  const p = project({
    ask: chain("on_interrupt: ask"),
    no: chain("on_interrupt: fail"),
    sh: `
version: 1
nodes:
  s: { type: script, run: "sleep 30" }
`,
  })
  p.fake.script = (r) => (r.node === "b" ? "hang" : "ok")
  const first = await p.engine()
  const a = await start(first, "ask")
  const f = await start(first, "no")
  const s = await start(first, "sh")
  await until(() => p.fake.held.length === 2)
  await first.close()
  const second = await p.engine()
  await second.idle(a)
  assert.deepEqual(second.needs().map((n) => [n.node, n.request.kind]).sort(), [["b", "interrupted"], ["s", "interrupted"]])
  assert.equal(second.get(a)!.status, "waiting")
  assert.equal((await finished(second, f)).error!.code, "interrupted")
  assert.deepEqual(await second.apply({ type: "decide", run: a, node: "b", choice: "approve" }), { ok: false, error: "invalid_choice", message: "choose one of: rerun, skip, fail" })
  await send(second, { type: "decide", run: a, node: "b", choice: "skip" })
  const done = await finished(second, a)
  assert.equal(done.status, "succeeded")
  assert.equal(done.nodes.b!.output, null)
  await send(second, { type: "decide", run: s, node: "s", choice: "fail" })
  assert.equal((await finished(second, s)).status, "failed")
})

test("a torn last line is dropped on open and the chain stays valid", async () => {
  const p = project({ f: chain() })
  p.fake.script = (r, call) => (r.node === "b" && call === 1 ? "hang" : "ok")
  const first = await p.engine()
  const id = await start(first, "f")
  await until(() => p.fake.held.length === 1)
  await first.close()
  const path = join(p.root, ".flows", "runs", id, "events.ndjson")
  const before = readEvents(p.root, id).length
  appendFileSync(path, '{"seq":99,"ts":"2026-01-01T00:00:')
  assert.equal(readEvents(p.root, id).length, before)
  const second = await p.engine()
  assert.equal((await finished(second, id)).status, "succeeded")
  const check = verifyRun(p.root, id)
  assert.ok(check.ok && check.tornBytes === 0)
  assert.deepEqual(foldRun(readEvents(p.root, id)), readRun(p.root, id))
  assert.ok(readFileSync(path, "utf8").endsWith("\n"))
})

test("a crash after any journal line still finishes the run", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: { type: set, values: {} }
  b: ${agent()}
  c: { type: set, values: {} }
  d: { type: set, values: {} }
edges:
  - a -> b
  - { from: a, to: c, when: "false" }
  - b -> d
  - { from: b, to: a, when: "nodes.b.visit < 2", loop: { max: 1 } }
`,
  })
  const e = await p.engine()
  const id = await start(e, "f")
  const whole = await finished(e, id)
  assert.equal(whole.status, "succeeded")
  const lines = readFileSync(join(p.root, ".flows", "runs", id, "events.ndjson"), "utf8").trimEnd().split("\n")
  for (let cut = 1; cut < lines.length; cut++) {
    const q = project({})
    q.write(`.flows/runs/${id}/events.ndjson`, `${lines.slice(0, cut).join("\n")}\n`)
    const again = await finished(await q.engine(), id)
    assert.equal(again.status, "succeeded", `cut after ${cut}`)
    assert.deepEqual([again.nodes.a!.visit, again.nodes.b!.visit, again.nodes.d!.visit, again.nodes.c!.status], [2, 2, 1, "skipped"], `cut after ${cut}`)
  }
})

test("for_each keeps finished items across a restart and honours max_parallel", async () => {
  const p = project({
    f: `
version: 1
nodes:
  list: { type: set, values: { xs: [a, b, c, d] } }
  each: { type: agent, provider: fake, prompt: "item {{ index }} {{ item }}", for_each: { items: nodes.list.output.xs, max_parallel: 2 } }
edges: [list -> each]
`,
  })
  p.fake.script = (r) => (r.prompt.startsWith("item 0") ? "zero" : "hang")
  const first = await p.engine()
  const id = await start(first, "f")
  await until(() => p.fake.held.length === 2)
  assert.equal(p.fake.calls.length, 3)
  assert.deepEqual(first.get(id)!.nodes.each!.items, { total: 4, done: 1, failed: 0 })
  await first.close()
  p.fake.calls = []
  p.fake.held = []
  p.fake.script = (r) => r.prompt.split("\n")[0]!
  const second = await p.engine()
  const run = await finished(second, id)
  assert.equal(run.status, "succeeded")
  assert.equal(p.fake.calls.length, 3)
  assert.deepEqual(run.nodes.each!.output, [{ text: "zero" }, { text: "item 1 b" }, { text: "item 2 c" }, { text: "item 3 d" }])
})

test("one failed item fails the node after the others end", async () => {
  const p = project({
    f: `
version: 1
nodes:
  each: { type: agent, provider: fake, prompt: "{{ item }}", for_each: { items: "[1, 2, 3]", max_parallel: 1 } }
`,
  })
  p.fake.script = (r) => (r.prompt.startsWith("2") ? new Error("no") : "ok")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "failed")
  assert.equal(run.error!.code, "items_failed")
  assert.equal(p.fake.calls.length, 3)
  assert.deepEqual(run.nodes.each!.items, { total: 3, done: 2, failed: 1 })
})

test("people and timers keep waiting across a restart, with the original deadline", async () => {
  const p = project({
    f: `
version: 1
nodes:
  w: { type: wait, duration: 1h }
  h: { type: human, prompt: "go {{ run.id }}?", fields: { n: { type: number, required: true } } }
  s: { type: set, values: { picked: "{{ nodes.h.output.choice }}", n: "{{ nodes.h.output.fields.n }}" } }
edges: [w -> s, h -> s]
`,
  })
  const first = await p.engine()
  const id = await start(first, "f")
  await p.clock.advance(30 * 60_000)
  assert.equal(first.get(id)!.status, "waiting")
  await first.close()
  const second = await p.engine()
  assert.equal(second.needs()[0]!.request.prompt, `go ${id}?`)
  const bad = async (extra: object) => (await second.apply({ type: "decide", run: id, node: "h", choice: "approve", ...extra }) as { error: string }).error
  assert.equal(await bad({}), "invalid_fields")
  assert.equal(await bad({ fields: { n: "x" } }), "invalid_fields")
  assert.equal(await bad({ fields: { n: 1, m: 2 } }), "invalid_fields")
  assert.equal(await bad({ choice: "maybe" }), "invalid_choice")
  assert.equal(await bad({ fields: { n: 1 }, visit: 9 }), "stale")
  await send(second, { type: "decide", run: id, node: "h", choice: "approve", fields: { n: 4 } })
  assert.equal(await bad({ fields: { n: 1 } }), "stale")
  await p.clock.advance(30 * 60_000)
  const run = await finished(second, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.s!.output, { picked: "approve", n: 4 })
  assert.equal(run.nodes.w!.attempts.length, 1)
})
