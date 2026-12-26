import assert from "node:assert/strict"
import { test } from "node:test"
import { afterWorkdays, type WorkCalendar } from "../../../src/flow/calendar/work.ts"
import { checkConfig } from "../../../src/flow/def/config.ts"
import { evaluate } from "../../../src/flow/def/index.ts"
import { CALENDAR } from "../../../src/flow/calendar/work.ts"
import { dayText, dayOf } from "../../../src/flow/def/functions/dates.ts"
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
