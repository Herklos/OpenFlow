// What a stopped request is taken to have cost: what the step before had cached has its own price.
import assert from "node:assert/strict"
import { test } from "node:test"
import { cutCost } from "../../../src/flow/limits/price.ts"
import { Meter, totalOf } from "../../../src/flow/providers/usage.ts"
import type { Catalog } from "../../../src/flow/catalog/types.ts"
import type { FlowsConfig } from "../../../src/flow/types.ts"

const config = { providers: { oc: { type: "opencode" } } } as unknown as FlowsConfig
const catalog = (cached?: number) => ({ models: [{ ref: "xai/g", price: { input: 1.25, output: 2.5, ...(cached === undefined ? {} : { cached }) } }] }) as unknown as Catalog
const tokens = (input: number, read: number, write = 0) => totalOf({ cost: 0.01, tokens: { input, output: 5, cache: { read, write } } })

test("the input of the step before is priced as cached, when the catalog knows a price for it", () => {
  const meter = new Meter()
  meter.set("s", tokens(301, 10_240))
  meter.see("s", "session.execution.started", {})
  const cut = meter.cut(100)!
  assert.deepEqual([cut.input, cut.cached], [10_541, 10_541])
  const usage = cutCost(config, "oc", "xai/g", catalog(0.2), { ...cut, output: 1 })!
  assert.equal(usage.estimated_usd!.toFixed(4), "0.0021")
  assert.equal(cutCost(config, "oc", "xai/g", catalog(), { ...cut, output: 1 })!.estimated_usd!.toFixed(4), "0.0132")
})

test("only the last step counts, and a first request has nothing cached", () => {
  const meter = new Meter("s", tokens(1000, 4000))
  meter.set("s", tokens(1200, 4000, 0))
  meter.see("s", "session.execution.started", {})
  assert.deepEqual([meter.cut(100)!.input, meter.cut(100)!.cached], [200, 200])
  const fresh = new Meter()
  fresh.see("t", "session.execution.started", {})
  assert.equal(fresh.cut(100)!.cached, undefined)
})

test("a step that missed the cache has filled it; a provider that has cached nothing by the second step has none", () => {
  const meter = new Meter()
  meter.set("s", tokens(9305, 128))
  meter.see("s", "session.execution.started", {})
  assert.deepEqual([meter.cut(100)!.input, meter.cut(100)!.cached], [9433, 9433])
  const first = new Meter()
  first.set("s", tokens(5000, 0))
  first.see("s", "session.execution.started", {})
  assert.equal(first.cut(100)!.cached, 5000)
  first.set("s", tokens(11_000, 0))
  assert.deepEqual([first.cut(100)!.input, first.cut(100)!.cached], [6000, undefined])
})

test("a request our plugin still keeps back has cost nothing", async () => {
  const meter = new Meter(undefined, undefined, 40)
  meter.see("s", "session.execution.started", {})
  assert.equal(meter.cut(100)!.input, 100, "the first one is not kept back")
  meter.set("s", tokens(5000, 0))
  meter.see("s", "session.step.ended", { finish: "tool-calls" })
  assert.equal(meter.cut(100), undefined)
  await new Promise((done) => setTimeout(done, 60))
  assert.equal(meter.cut(100)!.input, 5000)
})
