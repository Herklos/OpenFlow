import assert from "node:assert/strict"
import { test } from "node:test"
import { afterWorkdays, MON_TO_FRI } from "../../../src/flow/calendar/work.ts"
import { evaluate } from "../../../src/flow/def/expr-eval.ts"
import { atTime } from "../../../src/flow/def/functions/clock.ts"
import { parseCron, nextMatch } from "../../../src/flow/host/cron.ts"
import { midnight, nextMidnight } from "../../../src/flow/limits/ledger.ts"
import { isQuiet, lastStrike } from "../../../src/flow/ops/quiet.ts"
import { setZone, ZONE, zoneProblem } from "../../../src/flow/time/zone.ts"
import { writeIcs } from "../../../src/flow/files/calendar/ics.ts"

const PARIS = "Europe/Paris"
const at = (text: string) => new Date(text)
const inZone = (zone: string | undefined, time: string, expression: string) =>
  evaluate(expression, atTime(zone ? { [ZONE]: zone } : {}, time) as never)

test("today, now, day and a datetime without a zone go by the zone of the scope", () => {
  const late = "2026-02-28T23:30:00Z"
  assert.equal(inZone(PARIS, late, "today()"), "2026-03-01")
  assert.equal(inZone("America/New_York", late, "today()"), "2026-02-28")
  assert.equal(inZone(PARIS, late, "now()"), "2026-03-01T00:30:00+01:00")
  assert.equal(inZone("Asia/Tokyo", late, "format_date('2026-03-05T09:00', 'd MMM HH:mm')"), "5 Mar 09:00")
  assert.equal(inZone(PARIS, late, "at_zone('2026-03-05T09:00', 'Asia/Tokyo')"), "2026-03-05T17:00:00+09:00")
  assert.equal(inZone(PARIS, late, "day('2026-03-05T23:30:00Z')"), "6 March 2026")
  assert.equal(inZone(PARIS, late, "add_months('2026-01-31', 1)"), "2026-02-28")
  // The same time of day on the other side of the change of clocks.
  assert.equal(inZone(PARIS, late, "add_days('2026-03-28T09:00', 1)"), "2026-03-29T09:00:00+02:00")
  assert.equal(inZone(PARIS, late, "at_zone(null, 'Asia/Tokyo')"), null)
  assert.throws(() => inZone(PARIS, late, "at_zone('2026-03-05', 'Europe/Pari')"), /did you mean "Europe\/Paris"/)
  assert.match(zoneProblem("Paris"), /did you mean "Europe\/Paris"/)
  assert.match(zoneProblem("+01:00"), /is not a time zone/)
})

test("a schedule in the hour that does not exist runs at the next one, and in the doubled hour once", () => {
  const daily = parseCron("30 2 * * *")
  const fires = (from: string, to: string, cron = daily) => {
    const found: string[] = []
    for (let next = nextMatch(cron, at(from), at(to), PARIS); next; next = nextMatch(cron, next, at(to), PARIS)) found.push(next.toISOString())
    return found
  }
  assert.deepEqual(fires("2026-03-28T12:00:00Z", "2026-03-30T12:00:00Z"), ["2026-03-29T01:30:00.000Z", "2026-03-30T00:30:00.000Z"])
  assert.deepEqual(fires("2026-10-24T12:00:00Z", "2026-10-26T12:00:00Z"), ["2026-10-25T00:30:00.000Z", "2026-10-26T01:30:00.000Z"])
  // Asked between the two 02:30 of that night, it does not fire again.
  assert.equal(nextMatch(daily, at("2026-10-25T00:30:00Z"), at("2026-10-25T02:00:00Z"), PARIS), undefined)
  // Every hour stays every real hour.
  const hourly = parseCron("0 * * * *")
  assert.equal(fires("2026-10-24T23:30:00Z", "2026-10-25T03:00:00Z", hourly).length, 4)
  assert.equal(fires("2026-03-28T23:30:00Z", "2026-03-29T03:00:00Z", hourly).length, 4)
  // A 29 February comes in 2028.
  assert.deepEqual(fires("2026-01-01T00:00:00Z", "2028-12-31T00:00:00Z", parseCron("0 9 29 2 *")), ["2028-02-29T08:00:00.000Z"])
})

test("working hours, quiet hours and the midnight of the caps follow the zone", () => {
  const hours = { ...MON_TO_FRI, hours: [9 * 60, 17 * 60] as [number, number] }
  // Friday 18:00 in Paris, then two working days: Tuesday at the opening, after the clocks went forward.
  assert.equal(afterWorkdays(hours, at("2026-03-27T17:00:00Z"), 2, PARIS).toISOString(), "2026-04-01T07:00:00.000Z")
  setZone(PARIS)
  assert.equal(midnight(at("2026-03-29T10:00:00Z")), "2026-03-28T23:00:00.000Z")
  // The day of the spring change is 23 hours long.
  assert.equal(nextMidnight(at("2026-03-29T10:00:00Z")), Date.parse("2026-03-29T22:00:00Z"))
  assert.equal(isQuiet("22:00-07:00", at("2026-03-05T21:30:00Z")), true)
  assert.equal(lastStrike("08:00", at("2026-03-05T06:00:00Z")).toISOString(), "2026-03-04T07:00:00.000Z")
  setZone(undefined)
})

test("the .ics writes the right moment for a time in a zone", () => {
  const ics = writeIcs([{ id: "a", title: "t", start: "2026-03-05T09:00", zone: PARIS }, { id: "b", title: "u", start: "2026-07-05T09:00", zone: PARIS }], at("2026-01-01T00:00:00Z"))
  assert.match(ics, /DTSTART:20260305T080000Z/)
  assert.match(ics, /DTSTART:20260705T070000Z/)
})
