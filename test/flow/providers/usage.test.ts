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

test("the cached part of the step before is priced as cached, when the catalog knows a price for it", () => {
  const meter = new Meter()
  meter.set("s", tokens(301, 10_240))
  meter.see("s", "session.execution.started", {})
  const cut = meter.cut(100)!
  assert.deepEqual([cut.input, cut.cached], [10_541, 10_240])
  const usage = cutCost(config, "oc", "xai/g", catalog(0.2), { ...cut, output: 1 })!
  assert.equal(usage.estimated_usd!.toFixed(4), "0.0024")
  assert.equal(cutCost(config, "oc", "xai/g", catalog(), { ...cut, output: 1 })!.estimated_usd!.toFixed(4), "0.0132")
})

test("only the last step counts, a continued session starts from what it had, and a first request has nothing cached", () => {
  const meter = new Meter("s", tokens(1000, 4000))
  meter.set("s", tokens(1200, 4000, 0))
  meter.see("s", "session.execution.started", {})
  assert.deepEqual([meter.cut(100)!.input, meter.cut(100)!.cached], [200, undefined])
  const fresh = new Meter()
  fresh.see("t", "session.execution.started", {})
  assert.equal(fresh.cut(100)!.cached, undefined)
})
