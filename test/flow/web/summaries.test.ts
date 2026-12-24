import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { screenData, resolveScreen } from "../../../src/flow/screens/index.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { createRunIndex } from "../../../src/flow/web/runs.ts"
import { finished, send, start } from "../run/helpers.ts"
import { call, project, serve } from "./helpers.ts"

const INNER = `version: 1\ntitle: Inner\nnodes:\n  a: { type: agent, provider: fake, prompt: go }\n`
const OUTER = `version: 1\ntitle: Outer\nnodes:\n  sub: { type: flow, flow: inner }\n  b: { type: set, values: {} }\nedges:\n  - sub -> b\n`

test("summaries, cards and metrics count the cost of subflows once", async () => {
  const p = project({ inner: INNER, outer: OUTER })
  // The fake provider reports no usage, so one is added to what it returns.
  const run = p.fake.run.bind(p.fake)
  p.fake.run = async (...args) => ({ ...(await run(...args)), usage: { cost_usd: 0.5, input_tokens: 10 } })
  const engine = await p.engine()
  const id = await start(engine, "outer")
  await finished(engine, id)

  const runs = createRunIndex(p.root).list()
  const top = runs.find((r) => r.id === id)!
  assert.deepEqual([top.usage.cost_usd, top.usage_total.cost_usd, top.usage_total.input_tokens], [undefined, 0.5, 10])
  assert.equal(top.flow_title, "Outer")
  assert.match(top.def_hash, /^[0-9a-f]{16}$/)
  assert.deepEqual(top.steps, { sub: "succeeded", b: "succeeded" })
  assert.deepEqual(top.track, { "sub->b": "taken" })

  const config = loadConfig(p.root).config
  const data = screenData({ root: p.root, config, flows: loadFlows(p.root, config), domains: [], runs })
  const flows = ["outer", "inner"]
  const metrics = resolveScreen(data, { kind: "domain", name: "x" }, { id: "m", type: "metrics", days: 36500 }, flows)
  assert.ok(metrics.type === "metrics")
  assert.equal(metrics.cost_usd, 0.5)
  const board = resolveScreen(data, { kind: "domain", name: "x" }, { id: "b", type: "board", columns: [] }, flows)
  assert.ok(board.type === "board")
  assert.deepEqual(board.columns.flatMap((c) => c.cards.map((card) => card.cost_usd)), [0.5])

  const web = await serve(p.root)
  assert.equal((await call(web, `/api/flow/runs/${id}`)).json.usage_total.cost_usd, 0.5)
})

test("events put spilled outputs back, up to a cap per reply", async () => {
  const p = project({ big: `version: 1\nnodes:\n  a: { type: agent, provider: fake, prompt: go }\n  b: { type: agent, provider: fake, prompt: go }\nedges:\n  - a -> b\n` })
  p.fake.script = () => "x".repeat(5 * 1024 * 1024)
  const engine = await p.engine()
  const id = await start(engine, "big")
  await finished(engine, id)
  const web = await serve(p.root)
  const get = async (after: number) => (await call(web, `/api/flow/runs/${id}/events?after=${after}`)).json.events as { seq: number; type: string; data: any }[]
  const done = (await get(0)).filter((e) => e.type === "attempt_finished")
  assert.equal(done[0]!.data.output.text.length, 5 * 1024 * 1024)
  assert.ok(done[1]!.data.output.$file, "over the cap")
  assert.equal((await get(done[1]!.seq - 1))[0]!.data.output.text.length, 5 * 1024 * 1024)
})

test("saving checks the flow against the other flows", async () => {
  const caller = `version: 1\nnodes:\n  call: { type: flow, flow: target, inputs: { topic: x } }\n`
  const target = `version: 1\ninputs:\n  topic: { type: string }\nnodes:\n  a: { type: set, values: {} }\n`
  const p = project({ caller, target })
  const web = await serve(p.root)
  const validate = async (name: string, source: string) => (await call(web, "/api/flow/validate", { method: "POST", body: { name, source } })).json.flow.problems as { message: string; severity: string; line?: number }[]

  const unknown = await validate("caller", caller.replace("topic: x", "nope: x"))
  assert.deepEqual(unknown.map((x) => [x.severity, x.message]), [["error", 'flow "target" has no input "nope"']])
  assert.ok(unknown[0]!.line)
  const loop = `version: 1\nnodes:\n  back: { type: flow, flow: caller }\n`
  assert.match((await validate("target", loop)).map((x) => x.message).join("\n"), /subflow cycle/)
  assert.match((await validate("fresh", "version: 1\ntriggers: [{ type: flow, flow: gone }]\nnodes:\n  a: { type: set, values: {} }\n"))[0]!.message, /unknown flow "gone"/)
  const commits = "version: 1\ntriggers: [{ type: git }]\nnodes:\n  a: { type: script, run: git commit -m x }\n"
  assert.match((await validate("auto", commits))[0]!.message, /add `paths`/)

  const hash = (await call(web, "/api/flow/flows/target")).json.flow.hash
  const changed = target.replace("topic:", "subject:")
  const saved = await call(web, "/api/flow/flows/target", { method: "PUT", body: { source: changed, base_hash: hash } })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.json.flow.problems.map((x: { severity: string }) => x.severity), ["warning"])
  assert.match(saved.json.flow.problems[0].message, /flow "caller" would be invalid: .*no input "topic"/)
  assert.equal(readFileSync(join(p.root, ".flows/flows/target.yaml"), "utf8"), changed)

  writeFileSync(join(p.root, ".flows/flows/target.yaml"), target)
  const refused = await call(web, "/api/flow/flows/target", { method: "PUT", body: { source: loop, base_hash: hash } })
  assert.equal(refused.status, 422)
})
