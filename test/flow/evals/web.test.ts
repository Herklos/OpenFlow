// Starting an evaluation from the page: the plan and its hash, the refusals, the progress and the stops.
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { progressDir, readProgress } from "../../../src/flow/evals/progress.ts"
import { listResults } from "../../../src/flow/evals/results.ts"
import { checkGesture, gestureResult, sendGesture, writeGesture } from "../../../src/flow/host/inbox.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { Ledger } from "../../../src/flow/limits/ledger.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { call } from "../web/helpers.ts"
import { CONFIG, project } from "./helpers.ts"

const mock = (extra: string) => CONFIG.replace("fake: { type: mock }", `fake: { type: mock, ${extra} }`)

function setup(t: TestContext, config = mock("cost_usd: 0.01"), extra: Record<string, string> = {}) {
  return project(t, { ".flows/config.yaml": config, ...extra })
}

/** Every call takes this long, and answers as the schema asks. */
const slow = (ms: number) => ({ "script.json": JSON.stringify(Array.from({ length: 20 }, () => ({ delay_ms: ms }))) })
const SLOW = mock("cost_usd: 0.01, script: script.json")

async function serve(t: TestContext, root: string, options: { write?: boolean; host?: boolean } = {}) {
  const web = await startFlowWeb({ root, write: options.write ?? true })
  const host = options.host === false ? undefined : await startHost({ root })
  t.after(async () => { await host?.close(); await web.close() })
  const plan = async (query = "") => (await call(web, `/api/flow/evals/triage/plan${query}`)).json
  const send = (gesture: object) => call(web, "/api/flow/gesture", { method: "POST", body: { gesture } })
  const start = async (more: object = {}) => send({ type: "eval", name: "triage", max_cost_usd: 1, plan: (await plan()).hash, ...more })
  const progress = async () => (await call(web, "/api/flow/evals/triage")).json.progress
  const ended = async () => {
    await until(async () => (await progress())?.running === false)
    return progress()
  }
  return { web, host, plan, send, start, progress, ended }
}

async function until(what: () => unknown, ms = 15_000) {
  const end = Date.now() + ms
  while (!(await what())) {
    assert.ok(Date.now() < end, "timed out")
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
}

test("the plan gives calls, estimate and a hash that changes with what it depends on", async (t) => {
  const p = setup(t)
  const s = await serve(t, p.root, { write: false, host: false })
  const plan = await s.plan()
  assert.deepEqual([plan.total.calls, plan.case_runs, plan.total.unpriced_calls], [4, 4, 0])
  assert.ok(Math.abs(plan.total.cost_usd - 0.04) < 1e-9)
  assert.equal((await s.plan()).hash, plan.hash)
  assert.notEqual((await s.plan("?repeat=2")).hash, plan.hash)
  assert.equal((await s.plan("?models=writer")).total.calls, 2)
  p.write(".flows/prompts/sort.md", "Sort this: {{ inputs.message }}")
  assert.notEqual((await s.plan()).hash, plan.hash)
  p.write(".flows/config.yaml", mock("cost_usd: 0.02"))
  assert.notEqual((await s.plan()).hash, plan.hash)
  assert.equal((await call(s.web, "/api/flow/evals/nothing/plan")).status, 404)
  assert.equal((await call(s.web, "/api/flow/evals/triage/plan?prompts=../config.yaml")).status, 400)
  assert.equal((await call(s.web, "/api/flow/evals/triage/plan?prompts=none.md")).status, 422)
  const refused = await s.send({ type: "eval", name: "triage", max_cost_usd: 1, plan: plan.hash })
  assert.equal(refused.json.error, "read_only")
})

test("a start runs in the host, counts the spending and says how far it is, also in the stream", async (t) => {
  const p = setup(t)
  const s = await serve(t, p.root)
  let seen = ""
  const { get } = await import("node:http")
  const stream = get({ host: "127.0.0.1", port: s.web.port, path: "/api/flow/stream", headers: { host: `127.0.0.1:${s.web.port}`, authorization: `Bearer ${s.web.token}` } }, (res) => res.on("data", (chunk) => { seen += chunk }))
  t.after(() => stream.destroy())
  await until(() => seen.includes("hello"))
  const started = await s.start()
  assert.equal(started.status, 200, started.body)
  const progress = await s.ended()
  assert.deepEqual([progress.done, progress.total, progress.calls, progress.stopped], [4, 4, 4, undefined])
  assert.ok(Math.abs(progress.spent_usd - 0.04) < 1e-9)
  assert.equal(new Ledger(p.root).entries().length, 4)
  assert.equal(listResults(p.root, "triage").length, 1)
  await until(() => /event: eval\ndata: \{"name":"triage","running":false,"done":4/.test(seen))
})

test("a start is refused with a reason: no limit, a changed plan, no price, a cap, no host", async (t) => {
  const p = setup(t)
  const s = await serve(t, p.root)
  const hash = (await s.plan()).hash
  for (const max_cost_usd of [undefined, 0, -1, "2"]) {
    const reply = await s.send({ type: "eval", name: "triage", plan: hash, max_cost_usd })
    assert.equal(reply.status, 400)
    assert.match(reply.json.message, /max_cost_usd/)
  }
  p.write(".flows/prompts/sort.md", "Changed: {{ inputs.message }}")
  assert.equal((await s.send({ type: "eval", name: "triage", max_cost_usd: 1, plan: hash })).json.error, "plan_changed")
  p.write(".flows/config.yaml", `${mock("cost_usd: 0.01")}limits: { day_cost_usd: 0.001 }\n`)
  new Ledger(p.root)
  const { recordSpent } = await import("../../../src/flow/limits/spent.ts")
  recordSpent(p.root, { ts: new Date().toISOString(), flows: ["triage"], node: "sort", adapter: "fake", model: "acme/small", cost: 0.01 })
  const capped = await s.start()
  assert.equal(capped.json.error, "day_cap", capped.body)
  p.write(".flows/config.yaml", CONFIG.replace("type: mock", "type: command, command: [x]"))
  const unpriced = await s.start()
  assert.equal(unpriced.json.error, "unpriced_calls", unpriced.body)
  await s.host!.close()
  assert.equal((await s.start()).json.error, "no_host")
  assert.equal(readProgress(p.root, "triage"), undefined)
})

test("the limit and a stop end it between calls, and only one runs at a time", async (t) => {
  const p = setup(t, SLOW, slow(150))
  const s = await serve(t, p.root)
  await s.start({ max_cost_usd: 0.02 })
  const limited = await s.ended()
  assert.equal(limited.done, 2)
  assert.match(limited.stopped, /the limit of \$0\.02/)
  assert.equal((await s.send({ type: "eval_stop", name: "triage" })).json.error, "not_running")

  p.write(".flows/config.yaml", SLOW)
  assert.equal((await s.start()).status, 200)
  assert.equal((await s.start()).json.error, "eval_running")
  await until(async () => (await s.progress()).calls >= 1)
  assert.equal((await s.send({ type: "eval_stop", name: "triage" })).status, 200)
  const stopped = await s.ended()
  assert.match(stopped.stopped, /stopped on request/)
  assert.ok(stopped.done < 4)
})

test("a closing host stops it, a later one does not take it up, and a dead one is said to be interrupted", async (t) => {
  const p = setup(t, SLOW, slow(200))
  const s = await serve(t, p.root)
  await s.start()
  await s.host!.close()
  assert.match(readProgress(p.root, "triage")!.stopped!, /the host was closed/)

  // What a host that was killed leaves behind: still running, nobody holding it.
  const file = join(progressDir(p.root), "triage.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), running: true, stopped: undefined, claim: "gone" }))
  assert.match((await s.progress()).stopped, /^interrupted/)
  const calls = new Ledger(p.root).entries().length
  const lines: string[] = []
  const next = await startHost({ root: p.root, log: (line) => lines.push(line) })
  t.after(() => next.close())
  assert.ok(lines.some((l) => /evaluation triage: interrupted/.test(l)), lines.join("\n"))
  assert.equal((await s.progress()).running, false)
  assert.equal(new Ledger(p.root).entries().length, calls)
})

test("a start left in the inbox from before the host is refused, and the inbox checks its keys", async (t) => {
  const p = setup(t)
  const id = writeGesture(p.root, { type: "eval", name: "triage", max_cost_usd: 1, plan: "abcdef" }).slice(0, -5)
  await new Promise((resolve) => setTimeout(resolve, 10))
  const host = await startHost({ root: p.root })
  t.after(() => host.close())
  const result = await gestureResult(p.root, id, 5000)
  assert.equal(result?.ok === false && result.error, "stale")
  assert.ok("reason" in checkGesture({ type: "eval", name: "triage", plan: "abcdef" }))
  assert.ok("reason" in checkGesture({ type: "eval", name: "triage", plan: "abcdef", max_cost_usd: 1, prompts: ["../secrets.env"] }))
  assert.ok("gesture" in checkGesture({ type: "eval_stop", name: "triage" }))
  assert.ok(sendGesture(p.root, { type: "eval_stop", name: "triage" }).id)
})

test("the rules and what they answered", async (t) => {
  const p = setup(t, undefined, { ".flows/rules.yaml": "- { flow: triage, node: fix, choose: ok, max_per_day: 5 }\n" })
  const s = await serve(t, p.root, { write: false, host: false })
  const { json } = await call(s.web, "/api/flow/rules")
  assert.deepEqual(json.rules.map((r: { name: string; today: number }) => [r.name, r.today]), [["triage/fix", 0]])
  assert.deepEqual([json.answers, Array.isArray(json.problems)], [[], true])
})
