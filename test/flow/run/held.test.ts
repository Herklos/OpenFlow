// Why a step waits: `node_held`, once per node and reason, gone with the next attempt.
import assert from "node:assert/strict"
import { test } from "node:test"
import { strike } from "../../../src/flow/run/suspend/index.ts"
import { heldWords } from "../../../src/flow/run/state/held.ts"
import { events } from "../gateway/helpers.ts"
import { agent, project, send, start, until } from "./helpers.ts"

const fan = (rest = "") => `version: 1
${rest}
nodes:
  list: { type: set, values: { items: "{{ inputs.items }}" } }
  each: { type: agent, provider: fake, prompt: "do {{ item }}", for_each: { items: nodes.list.output.items, max_parallel: 200 } }
edges: [list -> each]
inputs: { items: json }
`

const items = Array.from({ length: 200 }, (_, i) => i)
const held = (root: string, id: string) => events(root, id).filter((e) => e.type === "node_held")

test("two hundred waiting items say each reason once, until an attempt starts", { timeout: 60_000 }, async () => {
  const p = project({ f: fan("concurrency: 4") }, "max_executions: 8\n")
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f", { items })
  await until(() => p.fake.held.length === 4)
  assert.deepEqual(held(p.root, id).map((x) => [x.data.node, x.data.why, x.data.for]), [["each", "flow_slots", "4"]])
  assert.deepEqual(e.get(id)!.nodes.each!.held, { why: "flow_slots", for: "4", since: "2026-01-01T00:00:00.000Z" })
  assert.equal(e.needs().length, 0)
  p.fake.release("each")
  await until(() => p.fake.calls.length === 5)
  assert.equal(held(p.root, id).length, 1)
  assert.equal(e.get(id)!.nodes.each!.held, undefined)

  // Another reason is said, also once.
  const other = await start(e, "f", { items })
  await until(() => p.fake.held.length === 8)
  await until(() => held(p.root, other).length === 1)
  assert.equal(held(p.root, other)[0]!.data.why, "slots")
  const third = await start(e, "f", { items })
  await until(() => held(p.root, third).length === 1)
  assert.deepEqual([held(p.root, third)[0]!.data.why, held(p.root, third)[0]!.data.for], ["slots", "8"])
  await send(e, { type: "cancel", run: third })
  await send(e, { type: "cancel", run: other })
})

test("a cap with no room beside a running attempt, and a suspended provider, are named", async () => {
  const p = project({ f: `version: 1\nbudget: { day_cost_usd: 1 }\nnodes:\n  a: ${agent("model: xai/grok")}\n  b: ${agent("model: xai/grok")}\n` })
  p.write(".flows/state/catalog.json", JSON.stringify({ at: new Date().toISOString(), bin: "opencode", source: "server", providers: [], models: [{ ref: "xai/grok", provider: "xai", name: "g", tools: true, price: { input: 3, output: 15 } }] }))
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => held(p.root, id).length === 1)
  assert.deepEqual([held(p.root, id)[0]!.data.why, held(p.root, id)[0]!.data.for], ["cap", "flow:f"])
  assert.match(heldWords(e.get(id)!.nodes.b!.held!), /the daily limit of flow f has no room/)

  const q = project({ f: `version: 1\nnodes:\n  a: ${agent("model: xai/grok")}\n` })
  strike(q.root, "xai", { code: "auth", message: "sign in again" }, new Date())
  const engine = await q.engine()
  const run = await start(engine, "f")
  await engine.idle(run)
  assert.deepEqual(engine.get(run)!.nodes.a!.held, { why: "paused", since: "2026-01-01T00:00:00.000Z" })
  assert.deepEqual(held(q.root, run).map((x) => [x.data.why, x.data.for]), [["provider", "xai"]])
})

test("a run that waits for a place under max_runs says so on the run, once", async () => {
  const p = project({ f: `version: 1\nnodes:\n  a: ${agent()}\n` }, "max_runs: 1\n")
  p.fake.script = () => "hang"
  const e = await p.engine()
  await start(e, "f")
  const second = await start(e, "f")
  const third = await start(e, "f")
  assert.deepEqual(e.get(second)!.held, { why: "runs", for: "1", since: "2026-01-01T00:00:00.000Z" })
  assert.equal(events(p.root, third).filter((x) => x.type === "run_held").length, 1)
  await until(() => p.fake.held.length === 1)
  p.fake.release("a")
  await until(() => p.fake.held.length === 1 && p.fake.calls.length === 2)
  assert.equal(e.get(second)!.held, undefined)
})
