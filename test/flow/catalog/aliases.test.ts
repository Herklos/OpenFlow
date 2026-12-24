import assert from "node:assert/strict"
import { test } from "node:test"
import { makerOf } from "../../../src/flow/catalog/families.ts"

test("the aliases of the claude command are one maker, so no review between them counts as independent", () => {
  const config = { families: [] } as unknown as Parameters<typeof makerOf>[1]
  assert.deepEqual(["sonnet", "opus", "haiku"].map((model) => makerOf(model, config)), ["anthropic", "anthropic", "anthropic"])
})
