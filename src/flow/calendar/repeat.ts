// `repeat:` of a kind: the dates a record comes round, worked out when asked and never stored. No file is read
// here: the web editor bundles the expression functions.
import { ExprError } from "../def/expr-tokens.ts"
import { isObject } from "../def/expr-eval.ts"
import { addDays, addMonths, daysBetween, parseWhen, type When } from "../def/functions/dates.ts"
import { currentZone } from "../time/zone.ts"
import type { Json, Repeat } from "../types.ts"

export const OCCURRENCES_MAX = 500

export const RHYTHMS = 'day, week, "2 weeks", month, "3 months" or year'

type Rhythm = { unit: "day" | "month"; n: number }

export function rhythm(value: Json | undefined): Rhythm | undefined {
  const match = typeof value === "string" ? /^(?:([1-9]\d{0,2}) *)?(day|week|month|year)s?$/.exec(value.trim().toLowerCase()) : null
  if (!match) return
  const n = Number(match[1] ?? 1)
  const unit = match[2]!
  return unit === "day" || unit === "week" ? { unit: "day", n: unit === "week" ? 7 * n : n } : { unit: "month", n: unit === "year" ? 12 * n : n }
}

type Series = { first: When; every?: Rhythm; until?: string }

export const dayPart = (text: string): string => text.slice(0, 10)

/** Undefined for a record without a first date. Throws when a value of the three cannot be read. */
function series(repeat: Repeat, fields: Record<string, Json>, zone: string | undefined): Series | undefined {
  const read = (name: string): When | undefined => {
    const value = fields[name]
    if (value === undefined || value === null || value === "") return
    const found = typeof value === "string" ? parseWhen(value, zone) : undefined
    if (!found) throw new ExprError(`"${name}" holds ${JSON.stringify(value)?.slice(0, 40)}, which is not a date`)
    return found
  }
  const first = read(repeat.from)
  if (!first) return
  const given = fields[repeat.every]
  const out: Series = { first }
  if (given !== undefined && given !== null && given !== "") {
    const every = rhythm(given)
    if (!every) throw new ExprError(`"${repeat.every}" holds ${JSON.stringify(given)?.slice(0, 40)}: write ${RHYTHMS}`)
    out.every = every
  }
  const last = repeat.until === undefined ? undefined : read(repeat.until)
  if (last) out.until = dayText(last)
  return out
}

/** The day of a moment in the zone it was read in. */
const dayText = (when: When): string => `${String(when.day.y).padStart(4, "0")}-${String(when.day.m).padStart(2, "0")}-${String(when.day.d).padStart(2, "0")}`

/** The n-th date, counted from the first: a short month does not move the dates after it. A time of day stays. */
function nth({ first, every }: Series, n: number): string | undefined {
  try {
    const at = !every ? addDays(first, 0) : every.unit === "day" ? addDays(first, n * every.n) : addMonths(first, n * every.n)
    return first.dateOnly ? at : at.slice(0, 16)
  } catch {
    // Past the year 9999.
    return
  }
}

/** The number of the first date on or after `day`, or a little before it. */
function near({ first, every }: Series, day: string): number {
  if (!every) return 0
  const target = parseWhen(day, first.zone)!
  const passed = every.unit === "day" ? daysBetween(first, target) / every.n : ((target.day.y - first.day.y) * 12 + target.day.m - first.day.m) / every.n
  return Math.max(0, Math.floor(passed) - 1)
}

/** Dates from `from` to `to`, both days included; datetimes as the clock of `zone` shows them. */
function between(found: Series, from: string, to: string, max: number): string[] {
  const out: string[] = []
  const end = found.until !== undefined && found.until < to ? found.until : to
  for (let n = near(found, from); out.length < max; n++) {
    const at = nth(found, n)
    if (at === undefined || dayPart(at) > end) break
    if (dayPart(at) >= from) out.push(at)
    if (!found.every) break
  }
  return out
}

export function occurrences(repeat: Repeat, fields: Record<string, Json>, from: string, to: string, zone = currentZone(), max = OCCURRENCES_MAX): string[] {
  const found = series(repeat, fields, zone)
  return found ? between(found, from, to, max) : []
}

/** The first date on a later day than `after`, or null when there is none. */
export function nextOccurrence(repeat: Repeat, fields: Record<string, Json>, after: string, zone = currentZone()): string | null {
  const found = series(repeat, fields, zone)
  if (!found) return null
  for (let n = near(found, after); ; n++) {
    const at = nth(found, n)
    if (at === undefined || (found.until !== undefined && dayPart(at) > found.until)) return null
    if (dayPart(at) > after) return at
    if (!found.every) return null
  }
}

// ---- which kinds repeat, for expressions ------------------------------------------------------------------------

export const REPEATS: unique symbol = Symbol("openflow.repeats")

let project: Record<string, Repeat> = {}

/** Reading the kinds says which repeat: that holds for expressions that travel with no run. */
export function setRepeats(repeats: Record<string, Repeat>): void {
  project = repeats
}

/** The `repeat:` of the record's kind, and the values it works on. */
export function repeatOf(fn: string, record: Json, scope: object): { repeat: Repeat; fields: Record<string, Json> } {
  if (!isObject(record) || typeof record.kind !== "string") throw new ExprError(`${fn}() takes a record, such as nodes.get.output.record`)
  const all = (scope as { [REPEATS]?: Record<string, Repeat> })[REPEATS] ?? project
  const repeat = Object.hasOwn(all, record.kind) ? all[record.kind]! : undefined
  if (!repeat) throw new ExprError(`${fn}(): kind "${record.kind}" does not repeat: add \`repeat:\` to .flows/kinds/${record.kind}.yaml`)
  return { repeat, fields: isObject(record.fields) ? record.fields : record }
}
