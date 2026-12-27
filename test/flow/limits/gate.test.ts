import assert from "node:assert/strict"
import { test } from "node:test"
import { agent, finished, project, send, start, tick, until } from "../run/helpers.ts"
import type { Fake } from "../run/helpers.ts"

const HOUR = 3_600_000

const paid = (fake: Fake, cost: number) => {
  const run = fake.run.bind(fake)
  fake.run = async (request, onEvent, signal) => ({ ...await run(request, onEvent, signal), usage: { cost_usd: cost } })
}

const one = (model = "xai/grok", rest = "") => `version: 1\n${rest}nodes: { a: ${agent(`model: ${model}`)} }\n`

/** A catalog file as a host would have left it. */
function priced(p: ReturnType<typeof project>, refs: string[]) {
  const models = refs.map((ref) => ({ ref, provider: ref.split("/")[0], name: ref, tools: true, price: { input: 1, output: 2 } }))
  p.write(".flows/state/catalog.json", JSON.stringify({ at: new Date().toISOString(), bin: "opencode", source: "server", providers: [], models }))
}

test("a provider cap counts only its provider, and is read from the file as it is now", async () => {
  const p = project({ x: one(), o: one("openai/gpt") }, "limits: { day_cost_by_provider: { xai: 1 } }\n")
  priced(p, ["xai/grok", "openai/gpt"])
  paid(p.fake, 1)
  const e = await p.engine()
  assert.equal((await finished(e, await start(e, "x"))).status, "succeeded")
  const held = await finished(e, await start(e, "x"))
  assert.equal(held.pause?.reason, "budget")
  assert.match(held.pause!.message!, /daily limit of provider xai is \$1\.00/)
  assert.equal((await finished(e, await start(e, "o"))).status, "succeeded")

  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock } }\nlimits: { day_cost_by_provider: { xai: 5 } }\n")
  assert.equal((await finished(e, await start(e, "x"))).status, "succeeded")
})

test("domain and flow caps count subflows once, and a flow in two domains counts in both", async () => {
  const p = project({
    top: `version: 1\nbudget: { day_cost_usd: 10 }\nnodes: { s: { type: flow, flow: child } }\n`,
    child: one(),
    other: one(),
  })
  p.write(".flows/domains/first.yaml", "version: 1\nflows: [top, child]\nbudget: { day_cost_usd: 2 }\n")
  p.write(".flows/domains/second.yaml", "version: 1\nflows: [child, other]\nbudget: { day_cost_usd: 1 }\n")
  priced(p, ["xai/grok"])
  paid(p.fake, 1)
  const e = await p.engine()
  assert.equal((await finished(e, await start(e, "top"))).status, "succeeded")
  // One dollar, once, in each domain: `second` is full, `first` is not.
  const other = await finished(e, await start(e, "other"))
  assert.match(other.pause!.message!, /spent \$1\.00 today, the daily limit of domain second/)
  const top = await start(e, "top")
  await e.idle(top)
  assert.match(e.get(top)!.pause!.message!, /domain second/)
})

test("an attempt that would go over together with a running one waits for it", async () => {
  const fan = `version: 1\nnodes:\n  a: ${agent("model: xai/grok")}\n  b: ${agent("model: xai/grok")}\n`
  const p = project({ fan }, "limits: { day_cost_usd: 0.4 }\n")
  priced(p, ["xai/grok"])
  paid(p.fake, 0.15)
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "fan")
  await tick()
  assert.equal(p.fake.calls.length, 1, "two guesses from the price do not fit: one at a time")
  p.fake.release("a")
  await until(() => p.fake.calls.length === 2)
  p.fake.release("b")
  assert.equal((await finished(e, id)).status, "succeeded")

  // The last cent: a second run does not start next to the first one.
  const q = project({ x: one() }, "limits: { day_cost_usd: 0.4 }\n")
  priced(q, ["xai/grok"])
  paid(q.fake, 0.39)
  q.fake.script = () => "hang"
  const f = await q.engine()
  const first = await start(f, "x")
  const second = await start(f, "x")
  await tick()
  assert.equal(q.fake.calls.length, 1)
  q.fake.release("a")
  await f.idle(first)
  await until(() => q.fake.calls.length === 2)
  q.fake.release("a")
  await f.idle(second)
  const third = await finished(f, await start(f, "x"))
  assert.equal(third.pause?.reason, "budget")
})

test("a run a daily cap paused goes on after midnight; an owner's pause stays", async () => {
  const p = project({ x: one() }, "limits: { day_cost_usd: 1 }\n")
  priced(p, ["xai/grok"])
  paid(p.fake, 1)
  const e = await p.engine()
  await finished(e, await start(e, "x"))
  const held = await start(e, "x")
  const kept = await start(e, "x")
  await e.idle(held)
  await send(e, { type: "pause", run: kept })
  await p.clock.advance(25 * HOUR)
  await e.idle(held)
  assert.equal(e.get(held)!.status, "succeeded")
  assert.equal(e.get(kept)!.status, "paused")
})

test("resume grants the level that stopped the run, for that run only", async () => {
  const two = `version: 1\nbudget: { day_cost_usd: 1 }\nnodes:\n  a: ${agent("model: xai/grok")}\n  b: ${agent("model: xai/grok")}\nedges: [a -> b]\n`
  const p = project({ two }, "limits: { day_cost_usd: 1 }\n")
  priced(p, ["xai/grok"])
  paid(p.fake, 1)
  const e = await p.engine()
  const id = await start(e, "two")
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /the daily limit is/)
  await send(e, { type: "resume", run: id })
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /daily limit of flow two/)
  await send(e, { type: "resume", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")
  const next = await finished(e, await start(e, "two"))
  assert.equal(next.status, "paused")
})

test("under a cap a model with no price asks once a day; allow and no cap do not ask", async () => {
  const p = project({ x: one("local/llama") }, "providers: { fake: { type: command, command: [x] } }\n")
  const config = (limits: string) => p.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: command, command: [x] } }\n${limits}`)
  config("limits: { day_cost_usd: 5 }\n")
  const e = await p.engine()
  const id = await start(e, "x")
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /local\/llama has no known price/)
  await p.clock.advance(25 * HOUR)
  assert.equal(e.get(id)!.status, "paused", "midnight does not answer this one")
  await send(e, { type: "resume", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")
  assert.equal((await finished(e, await start(e, "x"))).status, "succeeded")
  await p.clock.advance(25 * HOUR)
  config("limits: { day_cost_usd: 5, unpriced: allow }\n")
  assert.equal((await finished(e, await start(e, "x"))).status, "succeeded")
  config("")
  assert.equal((await finished(e, await start(e, "x"))).status, "succeeded")
})

test("a fallback of a provider that is over its cap is skipped", async () => {
  const flow = `version: 1\nnodes: { a: ${agent("model: openai/gpt, fallback_models: [xai/grok, google/gemini]")} }\n`
  const p = project({ x: one(), f: flow }, "limits: { day_cost_by_provider: { xai: 1 } }\n")
  priced(p, ["xai/grok", "openai/gpt", "google/gemini"])
  paid(p.fake, 1)
  const e = await p.engine()
  await finished(e, await start(e, "x"))
  const { ProviderError } = await import("../../../src/flow/types.ts")
  p.fake.script = (request) => (request.model === "openai/gpt" ? new ProviderError("down", "down", "provider") : "ok")
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.deepEqual(p.fake.calls.slice(1).map((c) => c.model), ["openai/gpt", "google/gemini"])
})
