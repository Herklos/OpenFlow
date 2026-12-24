// Subflows, limits and several runs at once.
import assert from "node:assert/strict"
import { test } from "node:test"
import { agent, finished, project, send, start, until } from "./helpers.ts"

const parent = {
  p: `
version: 1
inputs: { who: { type: string, default: me } }
nodes:
  sub: { type: flow, flow: child, inputs: { name: "{{ inputs.who }}" } }
  after: { type: set, values: { said: "{{ nodes.sub.output.say.text }}" } }
edges: [sub -> after]
`,
  child: `
version: 1
inputs: { name: { type: string, required: true } }
nodes:
  ok: { type: human, prompt: "ok {{ inputs.name }}?" }
  say: { type: agent, provider: fake, prompt: "say {{ inputs.name }}" }
edges: [ok -> say]
`,
}

test("a child waiting on a person makes the parent wait, also after a restart", async () => {
  const p = project(parent)
  p.fake.script = () => "hello"
  const first = await p.engine()
  const id = await start(first, "p")
  await first.idle(id)
  assert.equal(first.get(id)!.status, "waiting")
  const child = first.get(id)!.nodes.sub!.children[0]!
  assert.deepEqual(first.get(child)!.parent, { run: id, node: "sub" })
  assert.equal(first.get(child)!.trigger, "parent")
  await first.close()
  const second = await p.engine()
  await send(second, { type: "decide", run: child, node: "ok", choice: "approve" })
  const run = await finished(second, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.after!.output, { said: "hello" })
  assert.equal(second.list().length, 2)
})

test("cancel cascades to child runs, and pause holds them", async () => {
  const p = project(parent)
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "p")
  const child = e.get(id)!.nodes.sub!.children[0]!
  await send(e, { type: "pause", run: id })
  assert.equal(e.get(child)!.status, "paused")
  await send(e, { type: "resume", run: id })
  await send(e, { type: "decide", run: child, node: "ok", choice: "approve" })
  await until(() => p.fake.held.length === 1)
  await send(e, { type: "cancel", run: id })
  await e.idle()
  assert.equal(e.get(child)!.status, "cancelled")
  assert.equal(p.fake.held[0]!.signal.aborted, true)
  assert.equal((await e.apply({ type: "retry", run: child }) as { error: string }).error, "child_run")
})

test("concurrency, max_executions, max_runs, and two runs at once", async () => {
  const p = project({
    f: `
version: 1
concurrency: 2
nodes:
  a: ${agent()}
  b: ${agent()}
  c: ${agent()}
`,
    sub: `
version: 1
nodes:
  s: { type: flow, flow: f }
`,
  }, "max_runs: 2\nmax_executions: 3\n")
  p.fake.script = () => "hang"
  const e = await p.engine()
  const one = await start(e, "f")
  const two = await start(e, "sub")
  const three = await start(e, "f")
  await until(() => p.fake.held.length === 3)
  const running = (run: string) => p.fake.calls.filter((c) => c.run === run).length
  assert.equal(running(one), 2)
  const child = e.get(two)!.nodes.s!.children[0]!
  assert.equal(running(child), 1)
  assert.equal(e.get(three)!.status, "queued")
  let released = 0
  while (released < 9) {
    await until(() => p.fake.held.length > 0)
    assert.ok(p.fake.held.length <= 3)
    p.fake.release(p.fake.held[0]!.node)
    released++
  }
  for (const id of [one, two, three]) assert.equal((await finished(e, id)).status, "succeeded")
})

test("start is idempotent by run id and refuses bad input", async () => {
  const p = project(parent)
  const e = await p.engine()
  await start(e, "p", {}, "r-fixed")
  await start(e, "p", {}, "r-fixed")
  assert.equal(e.list().filter((r) => !r.parent).length, 1)
  const error = async (flow: string, inputs: Record<string, number>) => (await e.apply({ type: "start", flow, inputs }) as { error: string }).error
  assert.equal(await error("nope", {}), "unknown_flow")
  assert.equal(await error("child", {}), "invalid_inputs")
})
