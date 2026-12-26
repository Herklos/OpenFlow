import { test } from "node:test"
import assert from "node:assert/strict"
import { badColumn, columnRows, columnsFrom, freeColumn, withType } from "../../../../apps/openflow/src/edit/ui/steps/columns-model.ts"

test("columns are read from names, types and settings, and written as a map", () => {
  assert.deepEqual(columnsFrom(columnRows(["item", "amount"])), { item: "string", amount: "string" })
  const written = { item: "string", amount: { type: "number", format: "money", unit: "EUR" } }
  assert.deepEqual(columnsFrom(columnRows(written)), written)
  assert.deepEqual(columnRows({ item: {} }).map((r) => r.type), ["string"])
  assert.deepEqual(columnRows(undefined), [])
})

test("a new type keeps what else a column says", () => {
  const rows = columnRows({ day: "string", amount: { type: "string", required: true } })
  assert.equal(withType(rows[0]!, "date").raw, "date")
  assert.deepEqual(withType(rows[1]!, "number").raw, { type: "number", required: true })
})

test("a column name is free, and one that can not be used says why", () => {
  const rows = columnRows({ column_1: "string", column_3: "string" })
  assert.equal(freeColumn(rows), "column_4")
  assert.match(badColumn(rows, 0, "2nd")!, /starting with a letter/)
  assert.match(badColumn(rows, 0, "column_3")!, /Another column/)
  assert.equal(badColumn(rows, 0, "column_1"), undefined)
})
