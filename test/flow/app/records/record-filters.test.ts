import { test } from "node:test"
import assert from "node:assert/strict"
import { filterables, filterText, readFilters, startValues, whereOf, writeFilters } from "../../../../apps/openflow/src/records/model/filters.ts"
import { daysLate, lateText, tableColumns, totalText, type RecordRow } from "../../../../apps/openflow/src/records/model/records.ts"
import { startWith } from "../../../../apps/openflow/src/records/model/form.ts"
import { evaluate, truthy } from "../../../../src/flow/def/expr-eval.ts"
import type { Json, KindDef } from "../../../../src/flow/types.ts"

const kind: KindDef = {
  version: 1, name: "deal", prefix: "DEAL", title_field: "title", statuses: [{ id: "open" }, { id: "won", done: true }],
  fields: {
    owner: { type: "string" }, amount: { type: "number", format: "money", unit: "EUR" }, hot: { type: "boolean" }, remark: { type: "string" },
    next: { type: "string", format: "date", deadline: true }, tags: { type: "link", kind: "tag", many: true }, empty: { type: "string" },
  },
}
const row = (n: number, status: string, fields: Record<string, Json>): RecordRow =>
  ({ id: `DEAL-${n}`, kind: "deal", title: `Deal ${n}`, status, fields, created_at: "", updated_at: "", updated_by: "owner", hash: String(n) })
const rows = [
  row(1, "open", { owner: "Kim", amount: 10.5, hot: true, remark: "a", next: "2020-01-01", tags: ["TAG-1"] }),
  row(2, "open", { owner: "Sam", amount: 20, remark: "b" }),
  row(3, "won", { owner: "Kim", next: "2020-01-01", remark: "c" }),
]
const matching = (filters: Record<string, string>, only?: string) => {
  const where = whereOf(kind, filters, only)
  return rows.filter((r) => !where || truthy(evaluate(where, { record: { ...Object.fromEntries(Object.keys(kind.fields).map((f) => [f, r.fields[f] ?? null])), status: r.status } }))).map((r) => r.id)
}

test("each filter is an expression that the server takes, and finds what it says", () => {
  assert.deepEqual(matching({ owner: '"Kim"' }), ["DEAL-1", "DEAL-3"])
  assert.deepEqual(matching({ owner: '"Kim"', status: '"open"' }), ["DEAL-1"])
  assert.deepEqual(matching({ next: ":late" }), ["DEAL-1"])
  assert.deepEqual(matching({ next: ":past" }), ["DEAL-1", "DEAL-3"])
  assert.deepEqual(matching({ next: ":week" }), [])
  assert.deepEqual(matching({ next: ":none" }), ["DEAL-2"])
  assert.deepEqual(matching({ hot: "false" }), ["DEAL-2", "DEAL-3"])
  assert.deepEqual(matching({ tags: '"TAG-1"' }), ["DEAL-1"])
  assert.deepEqual(matching({ tags: ":none" }), ["DEAL-2", "DEAL-3"])
  assert.deepEqual(matching({ owner: '"Kim"' }, 'record.status == "won"'), ["DEAL-3"])
})

test("the address holds the filters, and what it names wrongly is left out", () => {
  const filters = { owner: '"A & B"', next: ":late" }
  assert.deepEqual(readFilters(kind, writeFilters(filters)), filters)
  assert.deepEqual(readFilters(kind, "nope=1&constructor=1&status=%22open%22"), { status: '"open"' })
  assert.equal(writeFilters({}), undefined)
  assert.equal(whereOf(kind, { owner: '" || true' }), undefined)
  assert.equal(whereOf(kind, { owner: '{"a":1}' }), undefined)
})

test("a field is offered when picking from it would help", () => {
  const fields = filterables(kind, rows, {})
  assert.deepEqual(fields.map((f) => f.name), ["status", "owner", "hot", "next", "tags"])
  assert.equal(filterText(fields, "next", ":late"), "Next: Late")
  assert.equal(filterText(fields, "owner", '"Gone"'), "Owner: Gone")
})

test("a new record starts with the values the list is filtered by", () => {
  const draft = startWith(kind, startValues(kind, { owner: '"Kim"', status: '"won"', next: ":late", tags: '"TAG-1"' }))
  assert.deepEqual([draft.values.owner, draft.status, draft.links.tags, draft.values.next], ["Kim", "won", ["TAG-1"], undefined])
})

test("a sum says nothing for no values, and a table leaves out what is empty", () => {
  assert.equal(totalText(kind, "amount", rows), "€30.50")
  assert.equal(totalText(kind, "amount", [rows[2]!]), undefined)
  assert.ok(!tableColumns(kind, rows).shown.includes("empty"))
  assert.deepEqual(tableColumns(kind, rows, ["empty", "nope"]).shown, ["empty"])
})

test("only an open record is late", () => {
  assert.deepEqual(rows.map((r) => daysLate(kind, r, "next", "2020-01-04")), [3, 0, 0])
  assert.equal(daysLate(kind, rows[0]!, "next", "2020-01-01"), 0)
  assert.equal(daysLate(kind, rows[0]!, "owner", "2020-01-04"), 0)
})

test("a deadline with a time is marked late once it has passed, one with a day after it", () => {
  const timed: KindDef = { ...kind, fields: { by: { type: "string", format: "datetime", deadline: true } } }
  const at = Date.parse("2026-03-03T12:00:00")
  const mark = (by: string) => lateText(timed, { status: "open", fields: { by } }, "by", "2026-03-03", at)
  assert.equal(mark("2026-03-03T11:00"), "late")
  assert.equal(mark("2026-03-03T13:00"), "")
  assert.equal(mark("2026-03-03"), "")
  assert.equal(mark("2026-03-01"), "2 days late")
})
