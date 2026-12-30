// The numbered rules of docs/flows/running.md, "How a run moves".
import assert from "node:assert/strict"
import { test } from "node:test"
import { agent, finished, project, send, start, statuses, tick, until } from "./helpers.ts"

test("rules 1-3 and 7: start nodes, dead paths are skipped, join all and any", async () => {
  const p = project({
    f: `
version: 1
inputs: { go: { type: boolean, default: true } }
nodes:
  a: { type: set, values: { n: 1 } }
  b: { type: set, values: { n: "{{ nodes.a.output.n + 1 }}" } }
  no: { type: set, values: {} }
  after_no: { type: set, values: {} }
  all: { type: set, values: { b: "{{ nodes.b.output.n }}" } }
  any: { type: set, join: any, values: {} }
  dead: { type: set, values: {} }
edges:
  - a -> b
  - { from: a, to: no, when: "!inputs.go" }
  - no -> after_no
  - b -> all
  - after_no -> all
  - b -> any
  - after_no -> any
  - no -> dead
  - after_no -> dead
`,
  })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.deepEqual(statuses(run), { a: "succeeded", b: "succeeded", no: "skipped", after_no: "skipped", all: "succeeded", any: "succeeded", dead: "skipped" })
  assert.deepEqual(run.nodes.all!.output, { b: 2 })
  assert.deepEqual(run.outputs, { all: { b: 2 }, any: {}, dead: null })
})

test("rule 3: join any starts on the first taken edge and ignores later ones", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: ${agent()}
  b: ${agent()}
  c: { type: set, join: any, values: {} }
edges: [a -> c, b -> c]
`,
  })
  p.fake.script = (r) => (r.node === "b" ? "hang" : "ok")
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => e.get(id)!.nodes.c!.status === "succeeded")
  assert.equal(e.get(id)!.status, "running")
  p.fake.release("b")
  const run = await finished(e, id)
  assert.equal(run.nodes.c!.visit, 1)
  assert.equal(run.status, "succeeded")
})

const review = (max: number, extra = "") => `
version: 1
nodes:
  build: ${agent()}
  review: ${agent("output: { type: object, required: [ok], properties: { ok: { type: boolean } } }")}
  ship: { type: set, values: {} }
${extra ? "  ask: { type: set, values: {} }\n" : ""}edges:
  - build -> review
  - { from: review, to: ship, when: "output.ok" }
  - { from: review, to: build, when: "!output.ok", loop: { max: ${max} } }
${extra}`

test("rule 4: a taken loop edge resets the region and starts the target again", async () => {
  const p = project({ f: review(3) })
  p.fake.script = (r, call) => (r.node === "review" ? `{"ok": ${call === 3}}` : "done")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.equal(run.nodes.build!.visit, 3)
  assert.equal(run.nodes.review!.visit, 3)
  assert.equal(run.nodes.ship!.visit, 1)
  assert.equal(run.edges["review->build"]!.loops, 2)
})

test("rule 5: a loop past max takes the exhausted edge, or fails the run", async () => {
  const p = project({ f: review(1, "  - { from: review, to: ask, on: exhausted }\n"), g: review(1) })
  p.fake.script = (r) => (r.node === "review" ? `{"ok": false}` : "done")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.deepEqual([run.nodes.ask!.status, run.nodes.ship!.status, run.nodes.review!.visit], ["succeeded", "skipped", 2])
  const failed = await finished(e, await start(e, "g"))
  assert.equal(failed.status, "failed")
  assert.equal(failed.error!.code, "loop_exhausted")
  assert.equal(failed.error!.node, "review")
})

test("rule 4: a loop cancels running work in its region and ignores the late result", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: { type: set, values: {} }
  slow: ${agent()}
  check: ${agent()}
  end: { type: set, values: {} }
edges:
  - a -> slow
  - a -> check
  - slow -> end
  - check -> end
  - { from: check, to: a, when: "nodes.check.visit < 2", loop: { max: 2 } }
`,
  })
  const late: ((text: string) => void)[] = []
  p.fake.script = (r) => (r.node === "slow" ? "hang" : "ok")
  const run = p.fake.run.bind(p.fake)
  // A provider that ignores the abort signal for its first call and answers later.
  p.fake.run = (request, onEvent, signal) => {
    if (request.node !== "slow" || request.visit !== 1) return run(request, onEvent, signal)
    p.fake.calls.push({ ...request, signal })
    return new Promise((resolve) => late.push((text) => resolve({ text })))
  }
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length === 1 && e.get(id)!.nodes.check!.visit === 2)
  assert.equal(p.fake.calls.find((c) => c.node === "slow")!.signal.aborted, true)
  late[0]!("too late")
  await tick()
  assert.equal(e.get(id)!.nodes.slow!.status, "running")
  p.fake.release("slow", "fresh")
  const done = await finished(e, id)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(done.nodes.slow!.output, { text: "fresh" })
})

test("rule 6: an unhandled failure fails the run and cancels the rest; a failure edge handles it", async () => {
  const p = project({
    f: `
version: 1
nodes:
  bad: { type: script, run: "exit 3" }
  slow: ${agent()}
  next: { type: set, values: {} }
edges: [bad -> next]
`,
    g: `
version: 1
nodes:
  bad: { type: script, run: "echo boom >&2; exit 3" }
  ok: { type: set, values: {} }
  fix: { type: set, values: { code: "{{ nodes.bad.error.code }}" } }
  end: { type: set, values: {} }
edges:
  - bad -> ok
  - { from: bad, to: fix, on: failure }
  - { from: bad, to: end, on: always }
`,
  })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const failed = await finished(e, await start(e, "f"))
  assert.equal(failed.status, "failed")
  assert.equal(failed.error!.code, "exit_code")
  assert.equal(failed.error!.node, "bad")
  assert.equal(failed.nodes.slow!.status, "cancelled")
  assert.equal(failed.nodes.next!.status, "pending")
  const handled = await finished(e, await start(e, "g"))
  assert.equal(handled.status, "succeeded")
  assert.deepEqual(statuses(handled), { bad: "failed", ok: "skipped", fix: "succeeded", end: "succeeded" })
  assert.deepEqual(handled.nodes.fix!.output, { code: "exit_code" })
})

test("retries back off and timeouts are failures", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: ${agent("retry: { max: 2, delay: 1s, backoff: 3 }")}
`,
    g: `
version: 1
nodes:
  a: ${agent("timeout: 5s")}
`,
  })
  p.fake.script = (_, call) => (call < 3 ? new Error("flaky") : "ok")
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => e.get(id)!.nodes.a!.status === "retrying")
  await p.clock.advance(999)
  assert.equal(p.fake.calls.length, 1)
  await p.clock.advance(1)
  await until(() => p.fake.calls.length === 2 && e.get(id)!.nodes.a!.status === "retrying")
  await p.clock.advance(2999)
  assert.equal(p.fake.calls.length, 2)
  await p.clock.advance(1)
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.a!.attempts.map((a) => a.status), ["failed", "failed", "succeeded"])

  p.fake.script = () => "hang"
  const slow = await start(e, "g")
  await until(() => p.fake.held.length === 1)
  await p.clock.advance(5000)
  const timed = await finished(e, slow)
  assert.equal(timed.status, "failed")
  assert.equal(timed.error!.code, "timeout")
  assert.equal(p.fake.held[0]!.signal.aborted, true)
})

test("run timeout, pause and resume, cancel, retry from a node", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: ${agent()}
  b: ${agent()}
  c: ${agent()}
edges: [a -> b -> c]
`,
    g: `
version: 1
timeout: 1m
nodes:
  a: ${agent()}
`,
  })
  p.fake.script = (r, call) => (r.node === "a" && call === 1 ? "hang" : r.node === "b" && call === 1 ? new Error("broke") : "ok")
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.held.length === 1)
  await send(e, { type: "pause", run: id })
  p.fake.release("a")
  await e.idle(id)
  assert.equal(e.get(id)!.status, "paused")
  assert.equal(e.get(id)!.nodes.b!.status, "pending")
  await send(e, { type: "resume", run: id })
  const failed = await finished(e, id)
  assert.equal(failed.status, "failed")
  await send(e, { type: "retry", run: id })
  const again = await finished(e, id)
  assert.equal(again.status, "succeeded")
  assert.deepEqual([again.nodes.a!.visit, again.nodes.b!.visit, again.nodes.c!.visit], [1, 2, 1])

  p.fake.script = () => "hang"
  const slow = await start(e, "g")
  await until(() => p.fake.held.length === 1)
  await p.clock.advance(60_000)
  assert.equal((await finished(e, slow)).error!.code, "timeout")

  const gone = await start(e, "f")
  await until(() => p.fake.held.some((h) => !h.signal.aborted))
  await send(e, { type: "cancel", run: gone })
  assert.equal((await finished(e, gone)).status, "cancelled")
  assert.equal(e.get(gone)!.nodes.a!.status, "cancelled")
  assert.deepEqual(await e.apply({ type: "cancel", run: gone }), { ok: false, error: "finished", message: `run ${gone} has finished` })
})

test("a paused run shows its nodes as held, not running; an attempt at work stays running", async () => {
  const p = project({ f: `
version: 1
nodes:
  many: { type: agent, provider: fake, prompt: x, for_each: { items: "[1, 2]", max_parallel: 1 } }
` })
  p.fake.script = () => "hang"
  const engine = await p.engine()
  const id = await start(engine, "f")
  await until(() => p.fake.held.length)
  await send(engine, { type: "pause", run: id })
  assert.equal(engine.get(id)!.nodes.many!.status, "running")
  p.fake.release("many")
  await until(() => engine.get(id)!.nodes.many!.held)
  assert.equal(engine.get(id)!.nodes.many!.status, "waiting")
  await send(engine, { type: "resume", run: id })
  assert.equal(engine.get(id)!.nodes.many!.held, undefined)
  await until(() => p.fake.held.length)
  p.fake.release("many")
  assert.equal((await finished(engine, id)).status, "succeeded")
})
