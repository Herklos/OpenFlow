import { test } from "node:test"
import assert from "node:assert/strict"
import { compareRows, sideLetter } from "../../../apps/openflow/src/data/compare.ts"
import { assign, countsText, fieldOptions, keyOptions, mapOf, readText, rowText, writeLabel } from "../../../apps/openflow/src/records/model/import.ts"
import type { KindDef } from "../../../src/flow/types.ts"

test("sides are set out by field, and key order makes no difference", () => {
  const rows = compareRows([{ a: { x: 1, y: 2 }, b: "1" }, { b: "2", a: { y: 2, x: 1 }, constructor: 1 }], { type: "object", properties: { b: { type: "string", title: "Second" } } })
  assert.deepEqual(rows.map((r) => [r.title, r.same]), [["Second", false], ["A", true], ["Constructor", false]])
  assert.equal(rows[2]!.values[0], undefined)
  assert.deepEqual(compareRows(["x", { a: 1 }]).map((r) => [r.title, r.same]), [["Answer", false]])
  assert.equal(compareRows([undefined, undefined]).length, 1)
  assert.equal(sideLetter(2), "C")
})

const kind: KindDef = { version: 1, name: "deal", prefix: "D", title_field: "name", statuses: [{ id: "open" }, { id: "closed_won", done: true }], fields: { name: { type: "string" }, amount: { type: "number", format: "money", unit: "EUR" } } }

test("a field takes one column", () => {
  const columns = [{ name: "A", field: "name" }, { name: "B", field: null }]
  assert.deepEqual(mapOf(assign(columns, "B", "name")), { A: null, B: "name" })
  assert.deepEqual(mapOf(assign(columns, "A", null)), { A: null, B: null })
  assert.deepEqual(fieldOptions(kind).map((o) => o.value), ["", "title", "status", "id", "body", "name", "amount"])
  assert.deepEqual(keyOptions(kind, columns).map((o) => o.value), ["", "name"])
})

test("what an import would do is said in words", () => {
  assert.equal(countsText({ create: 2, change: 1, same: 0, refuse: 3 }), "2 to create, 1 to change, 3 refused")
  assert.equal(writeLabel(kind, { create: 0, change: 1, same: 4, refuse: 0 }), "Import 1 record")
  assert.equal(writeLabel(kind, { create: 0, change: 0, same: 4, refuse: 0 }), "Nothing to import")
  assert.equal(rowText(kind, { line: 2, action: "change", title: "x", changes: { amount: [null, 5], status: ["open", "closed_won"] } }), "Amount: nothing becomes €5.00; Status: Open becomes Closed won")
  assert.equal(rowText(kind, { line: 2, action: "refuse", title: "x", problems: ["No name"] }), "No name")
})

test("a file from a spreadsheet is read in both encodings, and a workbook says what to do", () => {
  assert.deepEqual(readText(new TextEncoder().encode("é")), { text: "é" })
  assert.deepEqual(readText(Uint8Array.of(0xe9, 0x2c, 0x80)), { text: "é,€" })
  assert.match((readText(Uint8Array.of(0x50, 0x4b, 3, 4)) as { error: string }).error, /CSV/)
  assert.ok("error" in readText(Uint8Array.of(0xff, 0, 1)))
})
