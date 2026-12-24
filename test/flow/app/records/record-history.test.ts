import assert from "node:assert/strict"
import { test } from "node:test"
import { changeText, entrySentences } from "../../../../apps/openflow/src/records/model/history.ts"
import type { KindDef } from "../../../../src/flow/types.ts"

const kind: KindDef = {
  version: 1, name: "deal", prefix: "DEAL", title_field: "title",
  statuses: [{ id: "to_decide", title: "To decide" }, { id: "interviewing" }],
  fields: { amount: { type: "number", format: "money", unit: "EUR" }, close: { type: "string", format: "date", title: "Expected close" }, people: { type: "link", kind: "person", many: true }, won: { type: "boolean" } },
}
const refs = { "P-1": { id: "P-1", title: "Ada" }, "P-2": { id: "P-2", missing: true } }

test("a change reads as a sentence, with the titles and formats of the kind", () => {
  assert.equal(changeText(kind, "status", ["to_decide", "interviewing"], refs), "Status from To decide to Interviewing")
  assert.equal(changeText(kind, "amount", [null, 1200], refs), "Amount set to €1,200.00")
  assert.equal(changeText(kind, "close", ["2026-04-02", null], refs), "Expected close removed, was 2 Apr 2026")
  assert.equal(changeText(kind, "people", [["P-1"], ["P-1", "P-2", "…"]], refs), "People from Ada to Ada, P-2 (missing) and more")
  assert.equal(changeText(kind, "won", [true, false], refs), "Won from Yes to No")
  assert.equal(changeText(kind, "title", ["Old", "New"], refs), "Title from Old to New")
  assert.equal(changeText(kind, "body", [null, null], refs), "Text changed")
})

test("what an entry says beside who and when", () => {
  const entry = { at: "2026-03-01T10:00:00.000Z", by: "owner" }
  assert.deepEqual(entrySentences(kind, { ...entry, type: "created" }, refs), ["Created"])
  assert.deepEqual(entrySentences(kind, { ...entry, type: "changed" }, refs), ["Last changed"])
  assert.deepEqual(entrySentences(kind, { ...entry, type: "note", text: "Called" }, refs), [])
})
