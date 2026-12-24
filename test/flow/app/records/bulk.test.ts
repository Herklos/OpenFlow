import { test } from "node:test"
import assert from "node:assert/strict"
import { asCsv, asTabs } from "../../../../apps/openflow/src/data/sheet.ts"
import { bulkGestures, sharedFields, sheetRows } from "../../../../apps/openflow/src/records/model/bulk.ts"
import type { RecordRow } from "../../../../apps/openflow/src/records/model/records.ts"
import type { KindDef } from "../../../../src/flow/types.ts"

const kind: KindDef = {
  version: 1, name: "bill", prefix: "B", title_field: "name", statuses: [{ id: "open" }, { id: "paid", done: true }],
  fields: { name: { type: "string" }, amount: { type: "number", format: "money", unit: "EUR" }, text: { type: "string", format: "multiline" }, by: { type: "link", kind: "person" }, to: { type: "link", kind: "person", many: true } },
}
const row = (id: string, status: string, fields: RecordRow["fields"]): RecordRow => ({ id, kind: "bill", title: id, status, fields, created_at: "", updated_at: "", updated_by: "owner", hash: `h${id}` })

test("a cell that looks like a formula is text, and a separator inside a cell stays inside", () => {
  assert.equal(asCsv([["a,b", 'say "x"', -2, null], ["=1+1", "-x", "@y", "two\nlines"]]), "\"a,b\",\"say \"\"x\"\"\",-2,\r\n'=1+1,'-x,'@y,\"two\nlines\"\r\n")
  assert.equal(asTabs([["a\tb", "c\nd", 1]]), "a b\tc d\t1")
})

test("one value for many: only fields where that makes sense, only records it changes, each on what was seen", () => {
  assert.deepEqual(sharedFields(kind).map((f) => f.name), ["status", "amount", "by"])
  const rows = [row("B-1", "open", { amount: 3 }), row("B-2", "paid", {})]
  assert.deepEqual(bulkGestures(kind, rows, "status", "paid").map((w) => w.gesture), [{ type: "record", action: "update", kind: "bill", id: "B-1", base: "hB-1", status: "paid" }])
  assert.deepEqual(bulkGestures(kind, rows, "amount", null).map((w) => w.gesture), [{ type: "record", action: "update", kind: "bill", id: "B-1", base: "hB-1", fields: { amount: null } }])
  assert.deepEqual(sheetRows(kind, ["amount", "by"], [row("B-1", "open", { amount: 3, by: "P-1" })], { "P-1": { id: "P-1", kind: "person", title: "Kim" } }), [["Id", "Title", "Status", "Amount", "By"], ["B-1", "B-1", "Open", 3, "Kim"]])
})
