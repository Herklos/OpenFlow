// Counting working days. No file is read here: the web editor bundles the expression functions.
import { ExprError } from "../def/expr-tokens.ts"
import { addDays, dayOf, dayText, type When } from "../def/functions/dates.ts"
import { currentZone, instantOf, wallOf } from "../time/zone.ts"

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
