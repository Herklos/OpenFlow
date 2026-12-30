// Counting working days and hours. No file is read here: the web editor bundles the expression functions.
import { ExprError } from "../def/expr-tokens.ts"
import { addDays, dayOf, dayText, timeText, type When } from "../def/functions/dates.ts"
import { currentZone, instantOf, offsetMinutes, wallOf } from "../time/zone.ts"

/** `days`: 0 is Sunday. `hours`: minutes after midnight, from and to. */
export type WorkCalendar = { days: number[]; holidays: string[]; hours?: [number, number] }

export const MON_TO_FRI: WorkCalendar = { days: [1, 2, 3, 4, 5], holidays: [] }

let projectCalendar: WorkCalendar | undefined

/** Every process reads the config first: what it says holds for expressions that travel with no run. */
export function setCalendar(calendar: WorkCalendar | undefined): void {
  projectCalendar = calendar
}

export const CALENDAR: unique symbol = Symbol("openflow.calendar")

export const calendarOf = (scope: object): WorkCalendar => (scope as { [CALENDAR]?: WorkCalendar })[CALENDAR] ?? projectCalendar ?? MON_TO_FRI

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

const works = (calendar: WorkCalendar, day: string) => calendar.days.includes(weekday(day)) && !calendar.holidays.includes(day)

const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export const isWorkday = (calendar: WorkCalendar, when: When): boolean => works(calendar, dayText(when.day))

function limited(fn: string, n: number): void {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 100_000) throw new ExprError(`${fn}() takes a whole number of working days, at most 100000`)
}

/** How many days on the n-th working day after `day` is, or before it for a negative n. */
function distance(calendar: WorkCalendar, day: string, n: number): number {
  const step = n < 0 ? -1 : 1
  let passed = 0
  for (let left = Math.abs(n); left > 0; ) {
    passed += step
    // Holidays for years on end leave nothing to count.
    if (Math.abs(passed) > 800_000) throw new ExprError("the calendar has too few working days")
    if (works(calendar, shift(day, passed))) left--
  }
  return passed
}

export function addWorkdays(calendar: WorkCalendar, when: When, n: number): string {
  limited("add_workdays", n)
  return addDays(when, distance(calendar, dayText(when.day), n))
}

/** Working days after `a` up to and including `b`; negative when `b` is earlier, so that it undoes `add_workdays`. */
export function workdaysBetween(calendar: WorkCalendar, a: When, b: When): number {
  const from = dayText(a.day)
  const to = dayText(b.day)
  const [first, last, sign] = from <= to ? [shift(from, 1), to, 1] : [to, shift(from, -1), -1]
  const span = (Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000
  if (span > 200_000) throw new ExprError("workdays_between() takes dates at most 500 years apart")
  let count = 0
  for (let i = 0; i <= span; i++) if (works(calendar, shift(first, i))) count++
  return count ? sign * count : 0
}

/**
 * `2wd` after a moment: the same time of day, that many working days on. A moment outside working
 * time counts from the next opening, so a question asked on Saturday is not late on Sunday.
 */
export function afterWorkdays(calendar: WorkCalendar, since: Date, n: number, zone = currentZone()): Date {
  const [open, close] = calendar.hours ?? [0, 1440]
  let day = dayText(dayOf(since, zone))
  const clock = wallOf(since, zone)
  let minute = clock.h * 60 + clock.min + clock.s / 60
  if (!works(calendar, day) || minute >= close) {
    day = shift(day, distance(calendar, day, 1))
    minute = open
  } else minute = Math.max(minute, open)
  const [y, m, d] = shift(day, distance(calendar, day, n)).split("-").map(Number) as [number, number, number]
  const whole = Math.floor(minute)
  return instantOf({ y, m, d, h: Math.floor(whole / 60), min: whole % 60, s: Math.round((minute % 1) * 60), ms: 0 }, zone)
}

const HOUR = 3_600_000
const WEEK = 7 * 86_400_000

/** When a working day opens and closes, as moments: on a day the clocks change, what lies between is what passes. */
function openings({ hours: [open, close] = [0, 1440] }: WorkCalendar, zone: string | undefined): (day: string) => [number, number] {
  const offsets = new Map<number, number>()
  const offset = (week: number) => offsets.get(week) ?? offsets.set(week, offsetMinutes(new Date(week * WEEK), zone)).get(week)!
  return (day) => {
    const start = Date.parse(`${day}T00:00:00Z`)
    const week = Math.floor(start / WEEK)
    // Asking the zone for each of thousands of days is slow: ask only near a change of the clocks.
    const same = offset(week - 1)
    if (same === offset(week + 2)) return [start + (open - same) * 60_000, start + (close - same) * 60_000]
    const [y, m, d] = day.split("-").map(Number) as [number, number, number]
    const at = (minute: number) => instantOf({ y, m, d, h: Math.floor(minute / 60), min: minute % 60, s: 0, ms: 0 }, zone).getTime()
    return [at(open), at(close)]
  }
}

/** The moment `hours` working hours after `since`, or before it. One outside working time counts from the next opening (going back, the last closing). */
export function afterWorkhours(calendar: WorkCalendar, since: Date, hours: number, zone = currentZone()): Date {
  const window = openings(calendar, zone)
  const back = hours < 0
  const step = back ? -1 : 1
  const from = since.getTime()
  let left = Math.round(Math.abs(hours) * HOUR)
  let day = dayText(dayOf(since, zone))
  for (let passed = 0; passed <= 800_000; passed++, day = shift(day, step)) {
    if (!works(calendar, day)) continue
    const [open, close] = window(day)
    const at = back ? Math.min(close, from) : Math.max(open, from)
    const room = back ? at - open : close - at
    // What ends exactly at the closing time stays there.
    if (room > 0 && left <= room) return new Date(at + step * left)
    left -= Math.max(0, room)
  }
  throw new ExprError("the calendar has too few working days")
}

export function addWorkhours(calendar: WorkCalendar, when: When, n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) > 100_000) throw new ExprError("add_workhours() takes a number of working hours, at most 100000")
  const at = n === 0 ? when.at : afterWorkhours(calendar, when.at, n, when.zone)
  const year = wallOf(at, when.zone).y
  if (!(year >= 1 && year <= 9999)) throw new ExprError("add_workhours() leaves the years 1 to 9999")
  return timeText(at, when.zone)
}

/** Working hours from `a` to `b`, with two decimals; negative when `b` is earlier, so that it undoes `add_workhours`. */
export function workhoursBetween(calendar: WorkCalendar, a: When, b: When): number {
  const [from, to, sign] = a.at <= b.at ? [a.at, b.at, 1] : [b.at, a.at, -1]
  if (to.getTime() - from.getTime() > 200_000 * 86_400_000) throw new ExprError("workhours_between() takes dates at most 500 years apart")
  const window = openings(calendar, a.zone)
  const last = dayText(dayOf(to, a.zone))
  let total = 0
  for (let day = dayText(dayOf(from, a.zone)); day <= last; day = shift(day, 1)) {
    if (!works(calendar, day)) continue
    const [open, close] = window(day)
    total += Math.max(0, Math.min(close, to.getTime()) - Math.max(open, from.getTime()))
  }
  const hours = Math.round(total / (HOUR / 100)) / 100
  return hours ? sign * hours : 0
}
