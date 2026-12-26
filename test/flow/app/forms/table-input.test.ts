import assert from "node:assert/strict"
import { test } from "node:test"
import type { InputSpec } from "../../../../src/flow/types.ts"
import { readCells } from "../../../../apps/openflow/src/data/sheet.ts"
import { coerceForm, initialForm } from "../../../../apps/openflow/src/model/inputs.ts"
import { coerceTable, newRow, pasteInto, rowsOf, totals } from "../../../../apps/openflow/src/forms/rows.ts"

const spec = {
  type: "table", required: true,
  columns: [{ name: "what", type: "string", title: "Item", required: true }, { name: "amount", type: "number", format: "money", unit: "EUR" }, { name: "on", type: "date" }, { name: "sort", type: "string", enum: ["goods", "travel"] }, { name: "paid", type: "boolean" }],
  default: [{ what: "Paper", amount: 12.5, on: "2026-12-01", sort: "goods", paid: true }, { what: "Train", amount: "about 40", sort: "other" }],
} as InputSpec
const at = { row: 0, column: 0 }

test("rows an agent read come back as they were, and wrong cells are named", () => {
  const form = initialForm({ lines: spec })
  const { value, errors } = coerceTable(spec, form.lines)
  assert.deepEqual(value[0], { what: "Paper", amount: 12.5, on: "2026-12-01", sort: "goods", paid: true })
  assert.deepEqual(Object.keys(errors), ["1"])
  assert.deepEqual(Object.keys(errors[1]!).sort(), ["amount", "sort"])
  assert.match(coerceForm({ lines: spec }, form).errors.lines!, /^Row 2, Amount: .*, and 1 more to correct$/)
})

test("blank rows are not sent, and an emptied table is said", () => {
  const rows = [{ ...rowsOf(initialForm({ lines: spec }).lines)[0]! }, newRow(spec)]
  assert.equal(coerceTable(spec, JSON.stringify(rows)).value.length, 1)
  assert.equal(coerceForm({ lines: spec }, { lines: "[]" }).errors.lines, "Add at least one row")
  assert.deepEqual(coerceForm({ lines: { ...spec, required: false } }, { lines: "[]" }).inputs, { lines: [] })
  assert.deepEqual(coerceForm({ lines: { ...spec, required: false, default: undefined } }, {}), { inputs: {}, errors: {} })
})

test("cells pasted from a spreadsheet go over the ones there, and add rows", () => {
  const rows = [newRow(spec)]
  assert.equal(pasteInto(spec, rows, at, "just words, with a comma"), undefined)
  const plain = pasteInto(spec, rows, at, "Ink\t1.234,50\nPen\t3,20")!
  assert.deepEqual(plain.map((r) => [r.what, r.amount]), [["Ink", "1234.50"], ["Pen", "3,20"]])
  const named = pasteInto(spec, rows, at, "Amount;Item;Note;Sort;Paid\n5;Glue;x;Travel;yes\n")!
  assert.deepEqual(coerceTable(spec, JSON.stringify(named)).value, [{ what: "Glue", amount: 5, sort: "travel", paid: true }])
  assert.equal(pasteInto(spec, rows, { row: 0, column: 1 }, "7\t2026-01-02")![0]!.on, "2026-01-02")
})

test("text of a spreadsheet as cells, and the sum of amounts", () => {
  assert.deepEqual(readCells('a,"b, ""c""\nd"\r\n\r\ne,f'), [["a", 'b, "c"\nd'], ["e", "f"]])
  assert.deepEqual(readCells("one"), [["one"]])
  assert.deepEqual(totals(spec, [{ amount: "0,10" }, { amount: "0.2" }, { amount: "" }]), { amount: 0.3 })
  assert.deepEqual(totals(spec, [{ amount: "0,10" }, { amount: "x" }]), {})
})
