// The days of a month grid. Days are `YYYY-MM-DD` and are counted in UTC, so summer time never skips one.
import type { CalendarItem, CalendarPlan } from "../../../../../src/flow/web/contract.ts"

const DAY = 86_400_000
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const iso = (time: number) => new Date(time).toISOString().slice(0, 10)
const two = (n: number) => String(n).padStart(2, "0")

export const shiftDay = (day: string, by: number) => iso(utc(day) + by * DAY)
export const monthOf = (day: string) => day.slice(0, 7)
export const isMonth = (text: unknown): text is string => typeof text === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(text)
export const localDay = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
/** 0 is Sunday. */
export const weekday = (day: string) => new Date(utc(day)).getUTCDay()

export function shiftMonth(month: string, by: number): string {
  const [year, at] = month.split("-").map(Number)
  return iso(Date.UTC(year!, at! - 1 + by, 1)).slice(0, 7)
}

/** The same day of another month, or its last day when it is shorter. */
export function sameDay(day: string, month: string): string {
  const last = Number(shiftDay(`${shiftMonth(month, 1)}-01`, -1).slice(8))
  return `${month}-${two(Math.min(Number(day.slice(8)), last))}`
}

type WeekLocale = { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } }

/** The first day of the week where the reader is, 0 for Sunday. Monday when the browser cannot say. */
export function weekStart(locale: string): number {
  try {
    const found = new Intl.Locale(locale) as unknown as WeekLocale
    const first = (found.getWeekInfo?.() ?? found.weekInfo)?.firstDay
    return first ? first % 7 : 1
  } catch { return 1 }
}

/** Whole weeks that hold the month. */
export function monthWeeks(month: string, start: number): string[][] {
  const first = `${month}-01`
  const next = `${shiftMonth(month, 1)}-01`
  let day = shiftDay(first, -((weekday(first) - start + 7) % 7))
  const weeks: string[][] = []
  while (day < next) {
    weeks.push(Array.from({ length: 7 }, (_, i) => shiftDay(day, i)))
    day = shiftDay(day, 7)
  }
  return weeks
}

export type DayEntry = { kind: "run"; key: string; run: CalendarItem } | { kind: "plan"; key: string; plan: CalendarPlan }

/** What each day holds: runs, those that wait first, then planned starts by time. */
export function byDay(items: CalendarItem[], planned: CalendarPlan[]): Map<string, DayEntry[]> {
  const out = new Map<string, DayEntry[]>()
  const add = (day: string, entry: DayEntry) => { const list = out.get(day); if (list) list.push(entry); else out.set(day, [entry]) }
  for (const run of [...items].sort((a, b) => Number(b.waiting) - Number(a.waiting))) add(run.day, { kind: "run", key: run.run, run })
  for (const plan of [...planned].sort((a, b) => a.at.localeCompare(b.at))) add(plan.day, { kind: "plan", key: `${plan.flow} ${plan.at}`, plan })
  return out
}

const at = (day: string, options: Intl.DateTimeFormatOptions) => new Date(utc(day)).toLocaleDateString("en-GB", { timeZone: "UTC", ...options })
export const monthName = (month: string) => at(`${month}-01`, { month: "long", year: "numeric" })
export const longDay = (day: string) => at(day, { weekday: "long", day: "numeric", month: "long" })
/** `5 Jan`, with the year when it is not this one. */
export const shortDay = (day: string, now = localDay(new Date())) => at(day, { day: "numeric", month: "short", ...(day.slice(0, 4) === now.slice(0, 4) ? {} : { year: "numeric" }) })
export const weekdayName = (day: string) => at(day, { weekday: "short" })

/** The closest month with a day in it: the next one, else the last one before. */
export function nearestMonth(days: string[], month: string): string | undefined {
  const months = [...new Set(days.map(monthOf))].sort()
  return months.find((m) => m > month) ?? months.filter((m) => m < month).at(-1)
}
