import assert from "node:assert/strict"
import { test } from "node:test"
import { afterWorkdays, type WorkCalendar } from "../../../src/flow/calendar/work.ts"
import { checkConfig } from "../../../src/flow/def/config.ts"
import { evaluate } from "../../../src/flow/def/index.ts"
import { CALENDAR } from "../../../src/flow/calendar/work.ts"
import { dayText, dayOf } from "../../../src/flow/def/functions/dates.ts"
import { ZONE } from "../../../src/flow/time/zone.ts"
import { project, run } from "../host/helpers.ts"

const config = (text: string) => checkConfig(`version: 1\ncalendar: ${text}\n`)
const year = config('{ days: [mon-fri], holidays: [2026-12-25], hours: "09:00-18:00" }').config.calendar!
const on = (expr: string, calendar: WorkCalendar = year) => evaluate(expr, { [CALENDAR]: calendar })

test("working days skip weekends and holidays", () => {
  assert.equal(on("is_workday('2026-12-24')"), true)
  assert.equal(on("is_workday('2026-12-25')"), false)
  assert.equal(on("add_workdays('2026-12-24', 1)"), "2026-12-28")
  assert.equal(on("add_workdays('2026-12-28', -1)"), "2026-12-24")
  assert.equal(on("add_workdays('2026-12-26', 0)"), "2026-12-26")
  assert.equal(on("workdays_between('2026-12-24', '2026-12-29')"), 2)
  assert.equal(on("workdays_between('2026-12-29', '2026-12-24')"), -2)
  assert.equal(on("workdays_between('2026-12-26', '2026-12-27')"), 0)
  assert.equal(on("is_workday(null)"), null)
  assert.match(String(on("add_workdays('2026-03-06T17:30:00', 1)")), /^2026-03-09T17:30:00/)
  const sunday = config("{ days: [sun, tue-thu] }").config.calendar!
  assert.deepEqual(sunday.days, [0, 2, 3, 4])
  assert.equal(on("add_workdays('2026-03-05', 1)", sunday), "2026-03-08")
})

test("`2wd` counts from the next working moment", () => {
  const after = (since: string, n: number) => {
    const at = afterWorkdays(year, new Date(since), n)
    return `${dayText(dayOf(at))} ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`
  }
  assert.equal(after("2026-03-06T17:00:00", 1), "2026-03-09 17:00")
  assert.equal(after("2026-03-07T11:00:00", 2), "2026-03-11 09:00")
  assert.equal(after("2026-03-06T20:00:00", 1), "2026-03-10 09:00")
  assert.equal(after("2026-03-09T07:00:00", 1), "2026-03-10 09:00")
})

test("the config says what is wrong", () => {
  const messages = (text: string) => config(text).problems.map((p) => p.message).join("\n")
  assert.match(messages("{ days: [monday] }"), /not a day/)
  assert.match(messages("{ days: [] }"), /at least one/)
  assert.match(messages('{ holidays: [soon], hours: "18:00-09:00" }'), /must be a day[\s\S]*two times/)
})

test("a due date in working days is pinned to the run", async (t) => {
  const p = project(t, { ask: `version: 1
nodes: { ask: { type: human, prompt: hi, due: 2wd, options: [ { id: ok } ] } }
` }, 'version: 1\nproviders: { m: { type: mock } }\ncalendar: { days: [mon-sun], holidays: [] }\n')
  const done = await run(await p.host(), "ask")
  const { since, due } = done.nodes.ask!.request!
  assert.equal(Math.round((Date.parse(due!) - Date.parse(since)) / 86_400_000), 2)
  assert.deepEqual(done.def.calendar!.days, [0, 1, 2, 3, 4, 5, 6])
})

const hours = (expr: string, calendar: WorkCalendar = year, zone = "Europe/Paris") => evaluate(expr, { [CALENDAR]: calendar, [ZONE]: zone })
const bare = config("{ days: [mon-fri] }").config.calendar!

test("working hours count only inside working time", () => {
  // 2026-03-06 is a Friday.
  assert.equal(hours("add_workhours('2026-03-06T16:00', 4)"), "2026-03-09T11:00:00+01:00")
  assert.equal(hours("add_workhours('2026-03-06T14:00', 4)"), "2026-03-06T18:00:00+01:00", "ending at the closing time stays there")
  assert.equal(hours("add_workhours('2026-03-07T12:00', 1)"), "2026-03-09T10:00:00+01:00", "a weekend counts from the next opening")
  assert.equal(hours("add_workhours('2026-12-24T17:00', 2)"), "2026-12-28T10:00:00+01:00", "a holiday is skipped")
  assert.equal(hours("add_workhours('2026-03-06', 0.5)"), "2026-03-06T09:30:00+01:00", "a plain date is its start")
  assert.equal(hours("add_workhours('2026-03-09T11:00', -4)"), "2026-03-06T16:00:00+01:00")
  assert.equal(hours("add_workhours('2026-03-09T13:00', -4)"), "2026-03-09T09:00:00+01:00", "going back, the opening stays")
  assert.equal(hours("add_workhours('2026-03-08T12:00', -1)"), "2026-03-06T17:00:00+01:00")
  assert.equal(hours("add_workhours('2026-03-07T12:00', 0)"), "2026-03-07T12:00:00+01:00")
  assert.equal(hours("add_workhours(null, 1)"), null)
  assert.equal(hours("workhours_between('2026-03-06T16:00', '2026-03-09T11:00')"), 4)
  assert.equal(hours("workhours_between('2026-03-09T11:00', '2026-03-06T16:00')"), -4)
  assert.equal(hours("workhours_between('2026-03-07', '2026-03-08')"), 0)
  assert.equal(hours("workhours_between('2026-03-06T09:00', '2026-03-06T09:20')"), 0.33)
  for (const n of [0.5, 4, 13.25, 100, -0.5, -27]) {
    for (const from of ["2026-03-06T16:10", "2026-03-07T12:00", "2026-12-24T18:00", "2026-03-27"]) {
      assert.equal(hours(`workhours_between('${from}', add_workhours('${from}', ${n}))`), n, `${from} ${n}`)
    }
  }
})

test("without `hours` a whole working day counts; on a day the clocks change, what passes does", () => {
  assert.equal(hours("add_workhours('2026-03-06T23:00', 2)", bare), "2026-03-09T01:00:00+01:00")
  assert.equal(hours("add_workhours('2026-03-06T23:00', 1)", bare), "2026-03-07T00:00:00+01:00")
  // Europe/Paris jumps from 02:00 to 03:00 on Sunday 2026-03-29 and back on 2026-10-25.
  const sundays = config("{ days: [sun] }").config.calendar!
  assert.equal(hours("workhours_between('2026-03-29', '2026-03-30')", sundays), 23)
  assert.equal(hours("workhours_between('2026-10-25', '2026-10-26')", sundays), 25)
  const night = config('{ days: [sun], hours: "01:00-04:00" }').config.calendar!
  assert.equal(hours("workhours_between('2026-03-29', '2026-03-30')", night), 2)
  assert.equal(hours("workhours_between('2026-10-25', '2026-10-26')", night), 4)
  assert.equal(hours("add_workhours('2026-03-29T01:00', 2)", night), "2026-03-29T04:00:00+02:00")
  assert.equal(hours("add_workhours('2026-03-27T17:00', 2)"), "2026-03-30T10:00:00+02:00")
})

test("working hours have limits, and a calendar with few days does not loop for long", () => {
  assert.throws(() => hours("add_workhours('2026-03-06', 100001)"), /add_workhours\(\) takes a number of working hours/)
  assert.throws(() => hours("add_workhours('soon', 1)"), /add_workhours\(\) cannot read/)
  assert.throws(() => hours("workhours_between('1000-01-01', '2026-01-01')"), /at most 500 years/)
  const minute = config('{ days: [mon], hours: "09:00-09:01" }').config.calendar!
  const started = Date.now()
  assert.throws(() => hours("add_workhours('2026-03-06', 100000)", minute), /too few working days/)
  assert.equal(typeof hours("workhours_between('1600-01-01', '2026-01-01')", minute), "number")
  assert.ok(Date.now() - started < 20_000)
})
