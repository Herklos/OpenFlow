// Dates are calendar days of a time zone: the flow's, else the config's, else the machine's. Nothing here reads the clock.
import { currentZone, instantOf, offsetMinutes, wallOf } from "../../time/zone.ts"
import { ExprError } from "../expr-tokens.ts"

export type Day = { y: number; m: number; d: number }
/** `at` of a plain date is midnight at its start. `zone` is the one `day` was read in. */
export type When = { day: Day; at: Date; dateOnly: boolean; zone?: string }

const PATTERN = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-]\d\d:?\d\d)?)?$/
const DAY_MS = 86_400_000

/** Days since 1970-01-01, free of time zones. */
const serial = ({ y, m, d }: Day): number => {
  const date = new Date(0)
  date.setUTCFullYear(y, m - 1, d)
  return Math.round(date.getTime() / DAY_MS)
}

const fromSerial = (n: number): Day => {
  const date = new Date(n * DAY_MS)
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }
}

const local = (day: Day, zone: string | undefined, h = 0, min = 0, s = 0, ms = 0): Date => instantOf({ ...day, h, min, s, ms }, zone)

export function dayOf(at: Date, zone = currentZone()): Day {
  const { y, m, d } = wallOf(at, zone)
  return { y, m, d }
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")
export const dayText = (day: Day): string => `${pad(day.y, 4)}-${pad(day.m)}-${pad(day.d)}`

/** The time in a zone with its offset, such as 2026-01-31T09:00:00+01:00. */
export function timeText(at: Date, zone = currentZone()): string {
  const offset = offsetMinutes(at, zone)
  const suffix = `${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  const { h, min, s } = wallOf(at, zone)
  return `${dayText(dayOf(at, zone))}T${pad(h)}:${pad(min)}:${pad(s)}${suffix}`
}

/** Undefined when `text` is not a date or a datetime that exists. A datetime without a zone is in `zone`. */
export function parseWhen(text: string, zone = currentZone()): When | undefined {
  const match = PATTERN.exec(text.trim())
  if (!match) return
  const [, y, m, d, h, min, s, fraction, offset] = match
  const day = { y: Number(y), m: Number(m), d: Number(d) }
  if (day.y < 1 || dayText(fromSerial(serial(day))) !== `${y}-${m}-${d}`) return
  if (h === undefined) return { day, at: local(day, zone), dateOnly: true, zone }
  if (Number(h) > 23 || Number(min) > 59 || Number(s ?? 0) > 59) return
  const ms = Number((fraction ?? "").padEnd(3, "0").slice(0, 3))
  if (offset === undefined) {
    const at = local(day, zone, Number(h), Number(min), Number(s ?? 0), ms)
    return { day: dayOf(at, zone), at, dateOnly: false, zone }
  }
  const sign = offset.startsWith("-") ? -1 : 1
  const shift = offset === "Z" ? 0 : sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)))
  const at = new Date(serial(day) * DAY_MS + ((Number(h) * 60 + Number(min) - shift) * 60 + Number(s ?? 0)) * 1000 + ms)
  return { day: dayOf(at, zone), at, dateOnly: false, zone }
}

const shown = (value: unknown) => JSON.stringify(value)?.slice(0, 60) ?? "nothing"

export function readWhen(fn: string, value: unknown, zone?: string): When {
  const found = typeof value === "string" ? parseWhen(value, zone ?? currentZone()) : undefined
  if (!found) throw new ExprError(`${fn}() cannot read ${shown(value)} as a date: use YYYY-MM-DD or YYYY-MM-DDTHH:MM`)
  return found
}

function inRange(fn: string, day: Day): void {
  if (!(day.y >= 1 && day.y <= 9999)) throw new ExprError(`${fn}() leaves the years 1 to 9999`)
}

function sameClock(day: Day, { at, zone }: When): string {
  const { h, min, s, ms } = wallOf(at, zone)
  return timeText(local(day, zone, h, min, s, ms), zone)
}

/** A date stays a date; a datetime keeps its local time of day across daylight saving changes. */
export function addDays(when: When, n: number): string {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 4_000_000) throw new ExprError("add_days() needs a whole number of days")
  const day = fromSerial(serial(when.day) + n)
  inRange("add_days", day)
  return when.dateOnly ? dayText(day) : sameClock(day, when)
}

/** The same day of the month `n` months on, or its last day when it is shorter. */
export function addMonths(when: When, n: number): string {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 120_000) throw new ExprError("add_months() needs a whole number of months")
  const months = when.day.y * 12 + when.day.m - 1 + n
  const y = Math.floor(months / 12)
  const m = months - y * 12 + 1
  const day = { y, m, d: Math.min(when.day.d, fromSerial(serial({ y, m: m + 1, d: 0 })).d) }
  inRange("add_months", day)
  return when.dateOnly ? dayText(day) : sameClock(day, when)
}

export const daysBetween = (a: When, b: When): number => serial(b.day) - serial(a.day)

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const TOKENS = /\[([^\]]*)\]|yyyy|yy|MMMM|MMM|MM|M|EEEE|EEE|dd|d|HH|H|mm|ss/g

export function formatDate(when: When, pattern: string): string {
  if (pattern.length > 200) throw new ExprError("format_date() takes a pattern of at most 200 characters")
  const { day, at, zone } = when
  const clock = wallOf(at, zone)
  const month = MONTHS[day.m - 1]!
  const weekday = WEEKDAYS[((serial(day) + 4) % 7 + 7) % 7]!
  const values: Record<string, string> = {
    yyyy: pad(day.y, 4), yy: pad(day.y % 100), MMMM: month, MMM: month.slice(0, 3), MM: pad(day.m), M: String(day.m),
    EEEE: weekday, EEE: weekday.slice(0, 3), dd: pad(day.d), d: String(day.d),
    HH: pad(clock.h), H: String(clock.h), mm: pad(clock.min), ss: pad(clock.s),
  }
  return pattern.replace(TOKENS, (token, literal: string | undefined) => literal ?? values[token]!)
}

/** A day as people write it: "30 November 2026", or in the language of `locale`. */
export function dayFor({ day }: When, locale = "en-GB"): string {
  let known = false
  try { known = Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0 } catch { /* not a language tag */ }
  if (!known) throw new ExprError(`day() knows no language ${shown(locale)}: give one such as "fr" or "de-CH"`)
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(serial(day) * DAY_MS)
}
