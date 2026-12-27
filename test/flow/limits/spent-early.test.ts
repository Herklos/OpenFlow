// Money spent by calls that fail, are cancelled, or die with the host counts like any other.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Ledger } from "../../../src/flow/limits/ledger.ts"
import { agent, finished, project, send, start, tick, until } from "../run/helpers.ts"

const CATALOG = JSON.stringify({ at: new Date().toISOString(), bin: "opencode", source: "server", providers: [], models: [{ ref: "xai/grok", provider: "xai", name: "g", tools: true, price: { input: 1, output: 2 } }] })

function spending(flow: string, cost: number, limits = "limits: { day_cost_usd: 5 }\n") {
  const p = project({ x: flow }, limits)
  p.write(".flows/state/catalog.json", CATALOG)
  const run = p.fake.run.bind(p.fake)
  p.fake.run = async (request, onEvent, signal) => {
    onEvent({ kind: "status", text: "usage", usage: { input_tokens: 10, output_tokens: 1, cost_usd: cost } })
    return run(request, onEvent, signal)
  }
  const spent = () => new Ledger(p.root, p.clock.now).entries().reduce((sum, e) => sum + (e.cost ?? 0), 0)
  return { ...p, spent }
}

const flow = (rest = "") => `version: 1\nnodes: { a: ${agent(`model: xai/grok${rest}`)} }\n`

test("a call that fails is paid for, once", async () => {
  const p = spending(flow(), 0.5)
  p.fake.script = () => new Error("the provider broke")
  const e = await p.engine()
  const run = await finished(e, await start(e, "x"))
  assert.equal(run.status, "failed")
  assert.equal(run.usage.cost_usd, 0.5)
  assert.equal(p.spent(), 0.5)
})

test("a cancelled call and one that timed out are paid for", async () => {
  const p = spending(flow(", timeout: 1m"), 0.5)
  p.fake.script = () => "hang"
  const e = await p.engine()
  const one = await start(e, "x")
  await until(() => p.fake.held.length === 1)
  await send(e, { type: "cancel", run: one })
  await e.idle(one)
  await until(() => p.spent() === 0.5)
  const two = await start(e, "x")
  await until(() => p.fake.held.length === 2)
  await p.clock.advance(61_000)
  await e.idle(two)
  await until(() => p.spent() === 1)
  assert.equal(e.get(two)!.usage.cost_usd, 0.5)
})

test("a request stopped before it said what it used counts at a guess, and says so", async () => {
  const p = spending(flow(), 0)
  p.fake.run = (_request, onEvent, signal) => new Promise((_, reject) => {
    onEvent({ kind: "status", text: "usage", usage: { input_tokens: 10, output_tokens: 1, cost_usd: 0.5 } })
    signal.addEventListener("abort", () => {
      onEvent({ kind: "activity", text: "", usage: { input_tokens: 10, output_tokens: 1, cost_usd: 0.5 }, cut: { input: 100_000, output: 75_000 } })
      reject(new Error("stopped"))
    }, { once: true })
    p.fake.held.push({} as never)
  })
  const e = await p.engine()
  const id = await start(e, "x")
  await until(() => p.fake.held.length === 1)
  await send(e, { type: "cancel", run: id })
  await until(() => p.spent() === 0.75)
  assert.deepEqual([e.get(id)!.usage.cost_usd, e.get(id)!.usage.estimated_usd], [0.75, 0.25])
})

test("what an attempt had used when the host stopped is read at the next start, once", async () => {
  const p = spending(flow(), 2, "limits: { day_cost_usd: 3, on_over: finish }\n")
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "x")
  await until(() => p.fake.held.length === 1)
  await e.close()
  assert.equal(p.spent(), 0)
  const next = await p.engine()
  assert.equal(p.spent(), 2)
  await until(() => p.fake.held.length === 2)
  p.fake.release("a", { text: "ok", usage: { cost_usd: 2 } })
  assert.equal((await finished(next, id)).usage.cost_usd, 4)
  assert.equal((await finished(next, await start(next, "x"))).pause?.reason, "budget")
})

test("the first call of a day does not hold back all others, and one that turns out dear does", async () => {
  const p = spending(flow(), 4.9)
  p.fake.script = () => "hang"
  const usual = p.fake.run
  let dear = false
  p.fake.run = (request, onEvent, signal) => usual(request, (event) => { if (!event.usage || dear) onEvent(event) }, signal)
  const e = await p.engine()
  for (let i = 0; i < 3; i++) await start(e, "x")
  await until(() => p.fake.calls.length === 3)
  dear = true
  await start(e, "x")
  await until(() => p.fake.calls.length === 4)
  await start(e, "x")
  await tick()
  assert.equal(p.fake.calls.length, 4)
})
