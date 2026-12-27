import assert from "node:assert/strict"
import { test } from "node:test"
import { compare, mayDouble, sameText } from "../../../../apps/openflow/src/records/merge/model.ts"
import { daysLate, deadlineOf, recordDays, type RecordRow } from "../../../../apps/openflow/src/records/model/records.ts"
import { eachDate, nextDate } from "../../../../apps/openflow/src/records/model/repeats.ts"
import { clockIn, sameClock } from "../../../../apps/openflow/src/data/zones.ts"
import type { KindDef } from "../../../../src/flow/types.ts"

const contact: KindDef = {
  version: 1, name: "contact", prefix: "CON", title_field: "name", statuses: [{ id: "active" }],
  fields: { name: { type: "string" }, email: { type: "string", format: "email" }, phone: { type: "string" } },
}
const rent: KindDef = {
  version: 1, name: "rent", prefix: "R", title_field: "title", statuses: [{ id: "open" }, { id: "ended", done: true }],
  fields: { due: { type: "string", format: "date", deadline: true }, every: { type: "string" }, until: { type: "string", format: "date" } },
  repeat: { from: "due", every: "every", until: "until" },
}
const row = (fields: RecordRow["fields"], status = "open"): RecordRow => ({ id: "R-1", kind: "rent", title: "Flat 2", status, fields, created_at: "", updated_at: "", updated_by: "owner", hash: "h" })

test("a merge lists what is dropped first, then what is taken, and names what agrees", () => {
  const two = { id: "CON-1", title: "Zoé Durand" }
  const { rows, agreed } = compare({
    kind: "contact", keep: two, gone: { id: "CON-4", title: "Z. Durand" }, links: [], history: 0, plan: "0", fields: [
      { name: "title", keep: "Zoé Durand", gone: "Z. Durand", stays: "Zoé Durand", from: "keep" },
      { name: "status", keep: "active", gone: "active", stays: "active", from: "keep" },
      { name: "phone", keep: null, gone: "0600000000", stays: "0600000000", from: "gone" },
      { name: "email", keep: "z@example.com", gone: null, stays: "z@example.com", from: "keep" },
      { name: "name", keep: "Zoé Durand", gone: "Z. Durand", stays: "Zoé Durand", from: "keep" },
    ],
  }, contact)
  assert.deepEqual(rows.map((r) => [r.title, r.stays, r.taken, r.goes]), [["Name", "Zoé Durand", false, "Z. Durand"], ["Phone", "0600000000", true, undefined], ["Email", "z@example.com", false, undefined]])
  assert.deepEqual(agreed, ["Status"])
  assert.equal(sameText(["email", "phone", "name"]), "Same email, phone number and name")
  assert.deepEqual([mayDouble(contact), mayDouble(rent)], [true, false])
})

test("a record that repeats is on each of its dates, with a key of its own, and is never late", () => {
  const flat = row({ due: "2026-01-31", every: "month", until: "2026-03-31" })
  const february = eachDate(rent, [flat], "2026-02")
  assert.deepEqual(february.map((r) => r.occurrence), ["2026-01-31", "2026-02-28"])
  const { days } = recordDays(february, "due")
  assert.deepEqual([...days].map(([day, list]) => [day, list[0]!.key]), [["2026-01-31", "R-1 2026-01-31"], ["2026-02-28", "R-1 2026-02-28"]])
  assert.equal(eachDate(rent, [flat], "2026-06").length, 0)
  assert.equal(daysLate(rent, flat, "due", "2026-02-10"), 0)
  assert.equal(nextDate(rent, flat, "2026-02-28"), "2026-02-28")
  assert.deepEqual(deadlineOf(rent, flat, "2026-02-10"), { field: "due", day: "2026-02-28" })
  assert.equal(nextDate(rent, flat, "2026-04-01"), undefined)
  assert.equal(nextDate(rent, row(flat.fields, "ended"), "2026-02-10"), undefined)
  assert.deepEqual(eachDate(rent, [row({ due: "soon", every: "month" })], "2026-02").map((r) => r.occurrence), [undefined])
})

test("a zone says its clock, and two names of one clock are the same", () => {
  const now = new Date("2026-07-06T10:00:00Z")
  assert.equal(clockIn("Asia/Tokyo", now), "19:00 on Monday")
  assert.equal(clockIn("Mars/Base", now), undefined)
  assert.equal(sameClock("Europe/Paris", "Europe/Berlin", now), true)
  assert.equal(sameClock("Africa/Lagos", "Europe/London", now), false)
})
