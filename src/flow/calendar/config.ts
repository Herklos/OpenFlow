// `calendar:` of the config.
import { at, knownKeys, Reader, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { dayText, parseWhen } from "../def/functions/dates.ts"
import type { Json } from "../types.ts"
import { MON_TO_FRI, type WorkCalendar } from "./work.ts"

const NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const HOURS = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-4]):([0-5]\d)$/

function weekdays(problems: Problems, path: string, raw: Json): number[] {
  const out = new Set<number>()
  for (const item of Array.isArray(raw) ? raw : [raw]) {
    const [from, to, more] = typeof item === "string" ? item.toLowerCase().split("-").map((part) => NAMES.indexOf(part.trim())) : [-1]
    if (from === undefined || from < 0 || (to !== undefined && to < 0) || more !== undefined) {
      problems.error(path, `"${String(item)}" is not a day: use ${NAMES.join(", ")}, or a range such as mon-fri`)
      continue
    }
    for (let day = from; ; day = (day + 1) % 7) {
      out.add(day)
      if (day === (to ?? from)) break
    }
  }
  return [...out].sort((a, b) => a - b)
}

export function parseCalendar(problems: Problems, raw: Json | undefined): WorkCalendar | undefined {
  if (raw === undefined || raw === null) return
  if (!isObject(raw)) return void problems.error("calendar", "must be a map such as {days: [mon-fri], holidays: [2026-12-25]}")
  knownKeys(problems, "calendar", raw, ["days", "holidays", "hours"])
  const reader = new Reader(problems, "calendar", raw)
  const out: WorkCalendar = { days: raw.days === undefined ? [...MON_TO_FRI.days] : weekdays(problems, "calendar.days", raw.days), holidays: [] }
  if (!out.days.length) problems.error("calendar.days", "needs at least one working day")
  const holidays = raw.holidays ?? []
  if (!Array.isArray(holidays)) problems.error("calendar.holidays", "must be a list of days such as 2026-12-25")
  else holidays.forEach((day, i) => {
    const found = typeof day === "string" ? parseWhen(day) : undefined
    if (found?.dateOnly) out.holidays.push(dayText(found.day))
    else problems.error(at("calendar.holidays", i), "must be a day such as 2026-12-25")
  })
  const hours = reader.string("hours")
  if (hours !== undefined) {
    const match = HOURS.exec(hours.trim())
    const from = match ? Number(match[1]) * 60 + Number(match[2]) : NaN
    const to = match ? Number(match[3]) * 60 + Number(match[4]) : NaN
    if (from < to && to <= 1440) out.hours = [from, to]
    else problems.error("calendar.hours", 'must be two times of a day, such as "09:00-18:00"')
  }
  return out
}
