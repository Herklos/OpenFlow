// `budget`, `limits` and named `models`.
import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { agent, finished, project, send, start, tick } from "./helpers.ts"
import type { Fake } from "./helpers.ts"

/** Every call of the fake costs a dollar and 100 tokens. */
function paid(fake: Fake) {
  const run = fake.run.bind(fake)
  fake.run = async (...args) => ({ ...(await run(...args)), usage: { cost_usd: 1, input_tokens: 60, output_tokens: 40 } })
}

const chain = (budget: string) => `
version: 1
${budget}
nodes:
  a: ${agent()}
  b: ${agent()}
  c: ${agent()}
edges: [a -> b -> c]
`

test("a run over its budget pauses before the next attempt; resume allows as much again", async () => {
  const p = project({ f: chain("budget: { cost_usd: 1 }") })
  paid(p.fake)
  const e = await p.engine()
  const id = await start(e, "f")
  await e.idle(id)
  let run = e.get(id)!
  assert.equal(run.status, "paused")
  assert.equal(run.pause!.reason, "budget")
  assert.match(run.pause!.message!, /\$1\.00.*budget of f/)
  assert.equal(p.fake.calls.length, 1)

  await send(e, { type: "resume", run: id })
  await e.idle(id)
  assert.equal(p.fake.calls.length, 2)
  assert.equal(e.get(id)!.status, "paused")
  await send(e, { type: "resume", run: id })
  run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  assert.equal(run.pause, undefined)
})

test("token budgets and the config limits pause too, also after a restart", async () => {
  for (const [budget, config] of [["budget: { tokens: 100 }", ""], ["", "limits: { run_tokens: 100 }\n"], ["", "limits: { run_cost_usd: 0.5 }\n"]] as const) {
    const p = project({ f: chain(budget) }, config)
    paid(p.fake)
    const first = await p.engine()
    const id = await start(first, "f")
    await first.idle(id)
    assert.equal(first.get(id)!.pause?.reason, "budget", budget + config)
    await first.close()
    const e = await p.engine()
    await send(e, { type: "resume", run: id })
    await e.idle(id)
    assert.equal(p.fake.calls.length, 2, budget + config)
  }
})

test("an owner's pause says so", async () => {
  const p = project({ f: chain("") })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await send(e, { type: "pause", run: id })
  assert.deepEqual(e.get(id)!.pause, { reason: "owner" })
  await send(e, { type: "resume", run: id })
  assert.equal(e.get(id)!.pause, undefined)
})

test("a subflow's usage counts in its parent, and a child over budget pauses the top run", async () => {
  const child = chain("")
  const parent = (budget: string) => `
version: 1
${budget}
nodes:
  one: { type: flow, flow: child }
  two: { type: flow, flow: child }
edges: [one -> two]
`
  const p = project({ child, top: parent("budget: { cost_usd: 4 }") })
  paid(p.fake)
  const e = await p.engine()
  const id = await start(e, "top")
  await e.idle(id)
  assert.equal(p.fake.calls.length, 4)
  const run = e.get(id)!
  assert.equal(run.status, "paused")
  assert.equal(run.pause!.reason, "budget")
  const kid = e.get(run.nodes.two!.children[0]!)!
  assert.equal(kid.status, "paused")
  assert.equal(kid.pause!.reason, "budget")
  await send(e, { type: "resume", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")

  const q = project({ child: chain("budget: { cost_usd: 1 }"), top: parent("") })
  paid(q.fake)
  const other = await q.engine()
  const top = await start(other, "top")
  await other.idle(top)
  assert.equal(other.get(top)!.pause?.reason, "budget")
  assert.equal(q.fake.calls.length, 1)
})

test("limits.day_cost_usd counts the runs of today, and a resumed run gets a new allowance", async () => {
  const p = project({ f: chain(""), one: `version: 1\nnodes: { a: ${agent()} }\n` }, "limits: { day_cost_usd: 2 }\n")
  paid(p.fake)
  const e = await p.engine()
  await finished(e, await start(e, "one"))
  const id = await start(e, "f")
  await e.idle(id)
  assert.equal(p.fake.calls.length, 2)
  assert.match(e.get(id)!.pause!.message!, /daily limit/)
  await send(e, { type: "resume", run: id })
  await e.idle(id)
  assert.equal(p.fake.calls.length, 4)
  assert.equal(e.get(id)!.status, "succeeded")

  // Another run is still over, after a restart too; the next day it is not.
  await e.close()
  const again = await p.engine()
  const blocked = await start(again, "one")
  await again.idle(blocked)
  assert.equal(again.get(blocked)!.status, "paused")
  await p.clock.advance(36 * 3_600_000)
  const next = await start(again, "one")
  await tick()
  assert.equal((await finished(again, next)).status, "succeeded")
})

test("model names resolve when the run is created, in subflows too, and the source keeps them", async () => {
  const flow = `
version: 1
nodes:
  a: ${agent("model: reviewer, fallback_models: [builder, other/x]")}
  s: { type: flow, flow: child }
edges: [a -> s]
`
  const config = "models: { builder: xai/grok, reviewer: [openai/gpt, google/gemini] }\n"
  const p = project({ f: flow, child: `version: 1\nnodes: { b: ${agent("model: builder")} }\n` }, config)
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.deepEqual(p.fake.calls.map((c) => c.model), ["openai/gpt", "xai/grok"])
  const pinned = run.def.nodes[0]!
  assert.ok(pinned.type === "agent")
  assert.deepEqual([pinned.model, pinned.fallback_models], ["openai/gpt", ["google/gemini", "xai/grok", "other/x"]])
  const source = loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "f")!.def!.nodes[0]!
  assert.equal(source.type === "agent" && source.model, "reviewer")
})

test("bad budgets, limits and models are reported", () => {
  const p = project({ f: chain("budget: { cost_usd: 0, hours: 1 }") }, "limits: { run_tokens: 0 }\nmodels: { a: [] }\n")
  const config = loadConfig(p.root)
  assert.deepEqual(config.problems.map((x) => x.path).sort(), ["limits.run_tokens", "models.a"])
  const paths = loadFlows(p.root, config.config)[0]!.problems.map((x) => x.path).sort()
  assert.deepEqual(paths, ["budget.cost_usd", "budget.hours"])
})
