import assert from "node:assert/strict"
import { test } from "node:test"
import { domainCalendar } from "../../../src/flow/calendar/feed.ts"
import { publicRecord } from "../../../src/flow/privacy/fields.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { getRecord } from "../../../src/flow/records/store.ts"
import { hiring } from "./fixture.ts"

const BOOKING = `version: 1
name: booking
prefix: BKG
title_field: title
personal: [title, body]
statuses: [ { id: open } ]
fields:
  day: { type: string, format: date, deadline: true }
`

test("a kind marks its title and body as personal", (t) => {
  const p = hiring(t)
  p.write(".flows/kinds/booking.yaml", BOOKING)
  p.ok("record", "new", "booking", "title=Petra Quist, two nights", "day=2030-01-02", "--body", "Petra asked for a quiet room on the top floor")
  const def = loadKinds(p.root).find((k) => k.name === "booking")!.def!
  const record = getRecord(p.root, def, "BKG-1")!.record
  const shown = publicRecord(def, record)
  assert.equal(shown.title, "BKG-1")
  assert.equal(shown.body, "")
  assert.equal(publicRecord(def, record, ["title", "body"]).title, record.title)

  assert.match(p.ok("records", "export", "booking"), /^id,title \(personal\),status,day,body \(personal\),/)

  p.write(".flows/domains/inn.yaml", "version: 1\nflows: [screen]\nscreens: [ { type: records, id: days, kind: booking, view: calendar, date_field: day } ]\n")
  const ics = domainCalendar(p.root, "inn")!
  assert.match(ics, /SUMMARY:BKG-1/)
  assert.ok(!ics.includes("Petra"))

  p.write(".flows/kinds/booking.yaml", BOOKING.replace("[title, body]", "[titel]"))
  assert.match(p.cli(["validate"]).out, /lists title and body/)
})
