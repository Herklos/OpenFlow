import assert from "node:assert/strict"
import { test } from "node:test"
import { readIcs, writeIcs } from "../../../src/flow/files/calendar/ics.ts"

const calendar = (...events: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n")

test("folding, escaping, UTC, a zone and whole days", () => {
  const read = readIcs(calendar(
    ["UID:a", "SUMMARY:Lunch\\, then a long", "  walk\\; bring\\nshoes", "DTSTART:20260305T120000Z", "DTEND:20260305T130000Z", "BEGIN:VALARM", "DESCRIPTION:alarm", "END:VALARM"],
    ["UID:b", "SUMMARY:Call", "DTSTART;TZID=Europe/Paris:20260328T100000", "DURATION:PT90M", "RRULE:FREQ=WEEKLY;COUNT=3"],
    ["UID:c", "SUMMARY:Summer", 'DTSTART;TZID="Europe/Paris":20260705T100000'],
    ["UID:d", "SUMMARY:Fair", "DTSTART;VALUE=DATE:20260310", "DTEND;VALUE=DATE:20260313", "STATUS:CONFIRMED"],
    ["UID:e", "SUMMARY:Odd", "DTSTART;TZID=W. Europe Standard Time:20260310T080000"],
  ))
  assert.deepEqual(read[0], { id: "a", title: "Lunch, then a long walk; bring\nshoes", start: "2026-03-05T12:00:00Z", end: "2026-03-05T13:00:00Z", all_day: false })
  assert.deepEqual(read[1], { id: "b", title: "Call", start: "2026-03-28T10:00:00+01:00", end: "2026-03-28T11:30:00+01:00", all_day: false, zone: "Europe/Paris", repeats: "FREQ=WEEKLY;COUNT=3" })
  assert.equal(read[2]!.start, "2026-07-05T10:00:00+02:00")
  assert.deepEqual(read[3], { id: "d", title: "Fair", start: "2026-03-10", end: "2026-03-12", all_day: true, status: "confirmed" })
  assert.deepEqual([read[4]!.start, read[4]!.zone], ["2026-03-10T08:00:00", "W. Europe Standard Time"])
  assert.throws(() => readIcs("hello"), /not a calendar/)
  assert.throws(() => readIcs(calendar(["UID:x", "DTSTART:20261340T000000Z"])), /not a date/)
})

test("what is written reads back", () => {
  const text = writeIcs([
    { id: "1", title: "Très long ".repeat(12), start: "2026-03-05T09:00:00+01:00", end: "2026-03-05T10:00:00+01:00", location: "Room 1; east", description: "a\nb" },
    { id: "2", title: "Fair", start: "2026-03-10", end: "2026-03-12" },
    { id: "3", title: "Zoned", start: "2026-07-05T10:00", zone: "Europe/Paris" },
    { id: "4", title: "Day", start: "2026-03-10", all_day: true },
  ], new Date("2026-01-01T00:00:00Z"))
  assert.ok(text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75))
  const read = readIcs(text)
  assert.deepEqual([read[0]!.start, read[0]!.end, read[0]!.location, read[0]!.description], ["2026-03-05T08:00:00Z", "2026-03-05T09:00:00Z", "Room 1; east", "a\nb"])
  assert.equal(read[0]!.title, "Très long ".repeat(12))
  assert.deepEqual([read[1]!.start, read[1]!.end, read[1]!.all_day], ["2026-03-10", "2026-03-12", true])
  assert.equal(read[2]!.start, "2026-07-05T08:00:00Z")
  assert.deepEqual([read[3]!.start, read[3]!.end], ["2026-03-10", "2026-03-10"])
  assert.throws(() => writeIcs([{ id: "1", start: "2026-03-05" }]), /needs `title`/)
  assert.throws(() => writeIcs([{ id: "1", title: "x", start: "tomorrow" }]), /not a date/)
  assert.throws(() => writeIcs([{ id: "1", title: "x", start: "2026-03-05", end: "2026-03-05T10:00" }]), /same sort/)
  assert.ok(!writeIcs([{ id: "1\r\nX:y", title: "x", start: "2026-03-05" }]).includes("\nX:y"))
})
