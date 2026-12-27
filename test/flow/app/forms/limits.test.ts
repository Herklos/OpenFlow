import assert from "node:assert/strict"
import { test } from "node:test"
import { coerceForm, limitText } from "../../../../apps/openflow/src/model/inputs.ts"
import { setShape } from "../../../../apps/openflow/src/kind-edit/model.ts"

test("a number outside its limits is refused before it is sent, with the limits in words", () => {
  const specs = { stock: { type: "number", min: 0, unit: "kg" }, share: { type: "number", format: "percent", min: 0, max: 100 }, wait: { type: "number", format: "duration", max: 3600 }, free: { type: "number" } } as const
  assert.deepEqual(Object.values(specs).map(limitText), ["0 kg or more", "From 0% to 100%", "1h or less", ""])
  assert.deepEqual(coerceForm(specs, { stock: "-1", share: "120", wait: "2h", free: "-9" }), { inputs: { free: -9 }, errors: { stock: "Must be: 0 kg or more", share: "Must be: from 0% to 100%", wait: "Must be: 1h or less" } })
  assert.deepEqual(coerceForm(specs, { stock: "0", share: "100", wait: "1h" }), { inputs: { stock: 0, share: 100, wait: 3600 }, errors: {} })
})

test("limits go when a field stops being a number", () => {
  const source = "version: 1\nfields:\n  stock:\n    type: number\n    min: 0\n    max: 5\n"
  assert.doesNotMatch(setShape(source, "stock", { type: "number", min: 0, max: 5 }, "text"), /min|max/)
})
