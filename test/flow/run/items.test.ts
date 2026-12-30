// for_each with `key`, `needs` and `on_error`, `loop.renew`, and old journals.
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { foldRun } from "../../../src/flow/run/fold.ts"
import { runDir } from "../../../src/flow/run/journal.ts"
import { freeRunId } from "../../../src/flow/run/live.ts"
import type { FlowDef, FlowEvent, Json } from "../../../src/flow/types.ts"
import { agent, finished, project, start, until } from "./helpers.ts"

const fan = (each: string) => `
version: 1
inputs: { list: { type: json, required: true } }
nodes:
  work:
    type: agent
    provider: fake
    prompt: "{{ item.id }}"
    for_each: { items: inputs.list, ${each} }
  after: { type: set, values: {} }
edges:
  - { from: work, to: after, on: always }
`

const needs = "key: item.id, needs: item.on, max_parallel: 4"
const list = (spec: Record<string, string[]>): Json => Object.entries(spec).map(([id, on]) => ({ id, on }))

test("items start once what they need succeeded, in parallel where they can, across a restart", async () => {
  const p = project({ f: fan(needs) })
  p.fake.script = () => "hang"
  const first = await p.engine()
  const id = await start(first, "f", { list: list({ c: ["a", "b"], a: [], b: [], d: ["c"] }) })
  await until(() => p.fake.held.length === 2)
  assert.deepEqual(p.fake.held.map((h) => h.request.prompt.split("\n")[0]).sort(), ["a", "b"])
  p.fake.release("work")
  p.fake.release("work")
  await until(() => p.fake.held.length === 1)
  assert.ok(p.fake.held[0]!.request.prompt.startsWith("c"))
  await first.close()

  p.fake.held.length = 0
  p.fake.script = () => "ok"
  const e = await p.engine()
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  // a and b ran once; c was cut off and ran again.
  assert.deepEqual(p.fake.calls.map((c) => c.prompt.split("\n")[0]).sort(), ["a", "b", "c", "c", "d"])
})

test("an item behind a failed need is skipped, the others run", async () => {
  const p = project({ f: fan(needs) })
  p.fake.script = (r) => (r.prompt.startsWith("a") ? new Error("no") : "ok")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f", { list: list({ a: [], b: ["a"], c: ["b"], d: [] }) }))
  const work = run.nodes.work!
  assert.equal(work.status, "failed")
  assert.deepEqual(work.items, { total: 4, done: 1, failed: 1, skipped: 2 })
  assert.deepEqual(work.output, [null, null, null, { text: "ok" }])
  assert.match(work.error!.message, /1 of 4 items failed, 2 skipped; item 0/)
})

test("on_error: stop starts no further item, after the retries of the failed one", async () => {
  const p = project({ f: fan("on_error: stop, max_parallel: 1").replace("for_each:", "retry: { max: 1, delay_ms: 0 }\n    for_each:") })
  p.fake.script = (r) => (r.prompt.startsWith("b") ? new Error("no") : "ok")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f", { list: list({ a: [], b: [], c: [], d: [] }) }))
  assert.equal(run.nodes.work!.status, "failed")
  assert.deepEqual(run.nodes.work!.items, { total: 4, done: 1, failed: 1, skipped: 2 })
  assert.equal(p.fake.calls.length, 3)
})

test("unknown needs, cycles and repeated keys fail the node before anything runs", async () => {
  const cases: [Record<string, string[]> | Json, RegExp][] = [
    [list({ a: ["zz"] }), /needs "zz"/],
    [list({ a: ["b"], b: ["a"], c: [] }), /cycle/],
    [[{ id: "a" }, { id: "a" }], /used twice/],
  ]
  for (const [items, message] of cases) {
    const p = project({ f: fan(needs) })
    const e = await p.engine()
    const run = await finished(e, await start(e, "f", { list: items as Json }))
    assert.equal(run.nodes.work!.error?.code, "invalid_items")
    assert.match(run.nodes.work!.error!.message, message)
    assert.equal(p.fake.calls.length, 0)
  }
})

test("for_each keys are checked", () => {
  const p = project({ f: fan("needs: item.on, on_error: halt") })
  const problems = loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.map((x) => x.path)
  assert.deepEqual(problems.sort(), ["nodes.work.for_each", "nodes.work.for_each.on_error"])
})

const rounds = (renew: boolean) => `
version: 1
nodes:
  build: ${agent()}
  review: ${agent()}
  approve: { type: set, values: { again: "{{ nodes.approve.visit < 2 }}" } }
  stuck: { type: set, values: {} }
edges:
  - build -> review
  - { from: review, to: build, when: "nodes.review.visit % 2 == 1", loop: { max: 1 } }
  - { from: review, to: stuck, on: exhausted }
  - { from: review, to: approve, when: "nodes.review.visit % 2 == 0" }
  - { from: approve, to: build, when: "output.again", loop: { max: 2${renew ? ", renew: true" : ""} } }
`

test("loop renew gives the loops inside the region their rounds back and keeps its own count", async () => {
  for (const [renew, visits] of [[true, 4], [false, 3]] as const) {
    const p = project({ f: rounds(renew) })
    const e = await p.engine()
    const run = await finished(e, await start(e, "f"))
    assert.equal(run.status, "succeeded")
    assert.equal(run.nodes.review!.visit, visits, `renew ${renew}`)
    assert.equal(run.edges["approve->build"]!.loops, 1)
    assert.equal(run.nodes.stuck!.status, renew ? "skipped" : "succeeded")
  }
})

/** A journal as 0.14.0 wrote it: no reasons, no needs, no renew. */
test("a 0.14.0 journal folds as before", () => {
  const def: FlowDef = {
    version: 1, name: "old", inputs: {}, concurrency: 4, triggers: [],
    nodes: [{ id: "a", type: "set", values: {}, join: "all", retry: { max: 0, delay_ms: 0, backoff: 1 }, on_interrupt: "rerun", for_each: { items: "[1]", max_parallel: 4 } }],
    edges: [{ id: "a->a", from: "a", to: "a", on: "success", loop: { max: 1 } }],
  }
  const at = { node: "a", visit: 1, index: 0 }
  const steps: [string, Record<string, unknown>][] = [
    ["run_created", { id: "r-1", flow: "old", def, inputs: {}, trigger: "manual" }],
    ["run_started", {}],
    ["node_started", { node: "a", visit: 1, items: [1] }],
    ["run_paused", {}],
    ["run_resumed", {}],
    ["attempt_started", { ...at, attempt: 1 }],
    ["attempt_finished", { ...at, attempt: 1, status: "succeeded", output: 1, usage: { cost_usd: 2 } }],
    ["node_finished", { node: "a", visit: 1, status: "succeeded", output: [1] }],
    ["edges_resolved", { node: "a", edges: { "a->a": "not_taken" } }],
    ["run_paused", {}],
  ]
  const ts = "2026-01-01T00:00:00.000Z"
  const events = steps.map(([type, data], i): FlowEvent => ({ seq: i + 1, ts, type, data, prev: "", hash: "" }))
  assert.deepStrictEqual(foldRun(events), {
    id: "r-1", flow: "old", title: undefined, status: "paused", def, inputs: {}, parent: undefined, trigger: "manual",
    created_at: ts, started_at: ts, seq: steps.length, usage: { cost_usd: 2 },
    edges: { "a->a": { status: "not_taken", loops: 0 } },
    nodes: {
      a: {
        id: "a", status: "succeeded", visit: 1, children: [], started_at: ts, ended_at: ts, error: undefined, request: undefined,
        output: [1], items: { total: 1, done: 1, failed: 0 },
        attempts: [{ n: 1, index: 0, started_at: ts, ended_at: ts, status: "succeeded", model: undefined, session: undefined, usage: { cost_usd: 2 }, exit_code: undefined }],
      },
    },
  })
})

test("an item whose `when` is false is skipped with a null output, and what needs it does not wait", async () => {
  const p = project({ f: fan("when: item.id != 'a', " + needs) })
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "f", { list: list({ a: [], b: ["a"], c: [] }) }))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const work = run.nodes.work!
  assert.deepEqual((work.output as Json[]).map((o) => o === null), [true, false, false])
  assert.deepEqual(work.items, { total: 3, done: 2, failed: 0, skipped: 1 })
  assert.deepEqual(work.attempts.length, 2)
  const none = await finished(engine, await start(engine, "f", { list: list({ a: [] }) }))
  assert.equal(none.status, "succeeded")
  assert.deepEqual(none.nodes.work!.output, [null])
})

test("a run never takes the id of another", () => {
  const p = project({})
  const now = new Date("2026-01-02T03:04:05Z")
  mkdirSync(runDir(p.root, "r-20260102-030405-aaaa"), { recursive: true })
  const drawn = ["aaaa", "aaaa", "bbbb"]
  assert.equal(freeRunId(p.root, now, () => drawn.shift()!), "r-20260102-030405-bbbb")
})
