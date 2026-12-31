// The functions of expressions beyond the text basics of expr-eval.ts. Each is total or fails naming itself.
import { addWorkdays, addWorkhours, calendarOf, isWorkday, workdaysBetween, workhoursBetween } from "../../calendar/work.ts"
import { nextOccurrence, occurrences, repeatOf } from "../../calendar/repeat.ts"
import { cited } from "../../knowledge/cite.ts"
import type { Json } from "../../types.ts"
import { equal, format, isObject, member } from "../expr-eval.ts"
import { ExprError } from "../expr-tokens.ts"
import { isZone, zoneOf, zoneProblem } from "../../time/zone.ts"
import { add, round, tidy } from "./add.ts"
import { clockOf } from "./clock.ts"
import { gist } from "./gist.ts"
import { matches } from "./matches.ts"
import { lines, docText, mdTable, money, totals, xmlText } from "./text.ts"
import { addDays, addMonths, dayFor, dayOf, dayText, daysBetween, formatDate, readWhen, timeText } from "./dates.ts"

export const MAX_ITEMS = 10_000
const MAX_STRING = 4 * 1024 * 1024

const kind = (value: Json) => value === null ? "nothing" : Array.isArray(value) ? "a list" : typeof value === "object" ? "a map" : `a ${typeof value}`

function bounded(fn: string, list: Json[]): Json[] {
  if (list.length > MAX_ITEMS) throw new ExprError(`${fn}() takes at most ${MAX_ITEMS} items, got ${list.length}`)
  return list
}

const when = (fn: string, value: Json, scope: object) => readWhen(fn, value, zoneOf(scope))

/** A missing list is an empty one. */
function list(fn: string, value: Json): Json[] {
  if (value === null) return []
  if (!Array.isArray(value)) throw new ExprError(`${fn}() needs a list, got ${kind(value)}`)
  return bounded(fn, value)
}

function num(fn: string, value: Json, where = ""): number {
  if (typeof value !== "number") throw new ExprError(`${fn}() needs a number${where}, got ${kind(value)}`)
  return value
}

/** Missing values are left out, as in a spreadsheet. */
const numbers = (fn: string, value: Json): number[] => list(fn, value).flatMap((item, i) => (item === null ? [] : [num(fn, item, ` as item ${i}`)]))

const finite = (n: number): Json => (Number.isFinite(n) ? n : null)

/** A key, or a dotted path when the item has no key of that very name. */
function pick(item: Json, key: Json): Json {
  if (key === null || key === "") return item
  const name = format(key)
  if (!name.includes(".") || (isObject(item) && Object.hasOwn(item, name))) return member(item, name)
  return name.split(".").reduce(member, item)
}

function compare(a: Json, b: Json): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  if (typeof a === "number" && typeof b === "number") return a - b
  const x = format(a)
  const y = format(b)
  return typeof a === typeof b ? (x < y ? -1 : x > y ? 1 : 0) : typeof a === "number" ? -1 : typeof b === "number" ? 1 : x < y ? -1 : x > y ? 1 : 0
}

/** The same for equal values, whatever the order of their keys. */
export function canonical(value: Json, depth = 0): string {
  if (depth > 100) throw new ExprError("value is nested too deeply to compare")
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item, depth + 1)).join(",")}]`
  if (!isObject(value)) return JSON.stringify(value)
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key]!, depth + 1)}`).join(",")}}`
}

function extreme(fn: "min" | "max", args: Json[]): Json {
  const items = (args.length === 1 && (Array.isArray(args[0]) || args[0] === null) ? list(fn, args[0]!) : args).filter((item) => item !== null)
  const type = typeof items[0]
  if (items.length && ((type !== "number" && type !== "string") || items.some((item) => typeof item !== type))) {
    throw new ExprError(`${fn}() needs numbers only, or texts only`)
  }
  const sign = fn === "min" ? -1 : 1
  return items.reduce<Json>((best, item) => (best === null || compare(item, best) * sign > 0 ? item : best), null)
}

const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

function toNumber(value: Json): Json {
  if (value === null || typeof value === "number") return value
  const text = typeof value === "string" ? value.trim() : ""
  if (text === "" && typeof value === "string") return null
  if (DECIMAL.test(text) && Number.isFinite(Number(text))) return Number(text)
  throw new ExprError(`number() cannot read ${JSON.stringify(value).slice(0, 60)}: write digits with a dot for decimals`)
}

function replace(text: string, from: string, to: string): string {
  if (from === "") return text
  const parts = text.split(from)
  if (text.length + (parts.length - 1) * (to.length - from.length) > MAX_STRING) throw new ExprError("replace() gives a result that is too large")
  return parts.join(to)
}

const slug = (text: string) => text.slice(0, 10_000).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")

function group(items: Json[], key: Json): Json {
  const groups = new Map<string, Json[]>()
  for (const item of items) {
    const name = format(pick(item, key))
    const found = groups.get(name)
    if (found) found.push(item)
    else groups.set(name, [item])
  }
  // fromEntries defines own keys, so a group named `__proto__` is only a key.
  return Object.fromEntries(groups)
}

/** As `group_by`, kept as a list: `item.key` is the value itself, and nothing and empty text are one group. */
function groups(items: Json[], key: Json): Json {
  const found = new Map<string, { key: Json; items: Json[] }>()
  for (const item of items) {
    const value = pick(item, key)
    const one = value === "" ? null : value
    const name = canonical(one)
    const group = found.get(name)
    if (group) group.items.push(item)
    else found.set(name, { key: one, items: [item] })
  }
  return [...found.values()]
}

const FUNCTIONS: Record<string, (args: Json[], scope: object) => Json> = {
  sum: ([x]) => finite(add(numbers("sum", x!))),
  avg: ([x]) => {
    const all = numbers("avg", x!)
    return all.length ? finite(tidy(add(all) / all.length)) : null
  },
  min: (args) => extreme("min", args),
  max: (args) => extreme("max", args),
  round: ([x, digits = null]) => {
    if (x === null) return null
    const places = digits === null ? 0 : num("round", digits)
    if (!Number.isInteger(places) || places < 0 || places > 10) throw new ExprError("round() takes 0 to 10 decimal places")
    return finite(round(num("round", x!), places))
  },
  abs: ([x]) => (x === null ? null : Math.abs(num("abs", x!))),
  number: ([x]) => toNumber(x!),
  pluck: ([x, key]) => list("pluck", x!).map((item) => pick(item, key!)),
  where: ([x, key, value]) => list("where", x!).filter((item) => equal(pick(item, key!), value!)),
  unique: ([x]) => [...new Map(list("unique", x!).map((item) => [canonical(item), item])).values()],
  sort_by: ([x, key = null]) => [...list("sort_by", x!)].sort((a, b) => compare(pick(a, key), pick(b, key))),
  group_by: ([x, key]) => group(list("group_by", x!), key!),
  groups: ([x, key]) => groups(list("groups", x!), key!),
  range: ([x]) => {
    const n = num("range", x!)
    if (!Number.isInteger(n) || n < 0 || n > MAX_ITEMS) throw new ExprError(`range() takes a whole number from 0 to ${MAX_ITEMS}`)
    return Array.from({ length: n }, (_, i) => i)
  },
  concat: (args) => args.reduce<Json[]>((all, x) => bounded("concat", all.concat(list("concat", x))), []),
  merge: (args) => Object.fromEntries(args.flatMap((x) => {
    if (x === null) return []
    if (!isObject(x)) throw new ExprError(`merge() needs maps, got ${kind(x)}`)
    return Object.entries(x)
  })),
  difference: ([a, b]) => {
    const out = new Set(list("difference", b!).map((item) => canonical(item)))
    return list("difference", a!).filter((item) => !out.has(canonical(item)))
  },
  count: ([x, key, value]) => list("count", x!).filter((item) => equal(pick(item, key!), value!)).length,
  or: (args) => args.find((x) => x !== null && x !== "" && !(Array.isArray(x) && !x.length)) ?? null,
  money: ([x, currency]) => (x === null || x === "" ? null : money(num("money", x!), currency!)),
  xml: ([x]) => (x === null ? "" : xmlText(x!)),
  totals: ([x, amount, currency, instead = null]) => totals(list("totals", x!), (item) => pick(item, amount!), (item) => pick(item, currency!), instead === null ? "" : format(instead)),
  lines: ([x, template], scope) => lines(list("lines", x!), format(template!), pick, zoneOf(scope)),
  md_table: ([x, columns]) => mdTable(list("md_table", x!), columns === undefined ? undefined : list("md_table", columns).map(format)),
  doc_text: ([x, scan]) => docText(x!, scan === undefined ? undefined : format(scan)),
  cited: ([x, passages]) => cited(format(x!), list("cited", passages!)),
  values: ([x]) => (isObject(x) ? bounded("values", Object.values(x)) : []),
  replace: ([x, from, to]) => replace(format(x!), format(from!), format(to!)),
  slug: ([x]) => slug(format(x!)),
  gist: ([x]) => gist(format(x!)),
  is_workday: ([x], scope) => (x === null || x === "" ? null : isWorkday(calendarOf(scope), when("is_workday", x, scope))),
  add_workdays: ([x, n], scope) => (x === null ? null : addWorkdays(calendarOf(scope), when("add_workdays", x, scope), num("add_workdays", n!))),
  workdays_between: ([a, b], scope) => (a === null || b === null ? null : workdaysBetween(calendarOf(scope), when("workdays_between", a, scope), when("workdays_between", b, scope))),
  add_workhours: ([x, n], scope) => (x === null ? null : addWorkhours(calendarOf(scope), when("add_workhours", x, scope), num("add_workhours", n!))),
  workhours_between: ([a, b], scope) => (a === null || b === null ? null : workhoursBetween(calendarOf(scope), when("workhours_between", a, scope), when("workhours_between", b, scope))),
  matches: (args) => matches(args),
  today: (_, scope) => dayText(dayOf(clockOf(scope), zoneOf(scope))),
  now: (_, scope) => timeText(clockOf(scope), zoneOf(scope)),
  occurrences: ([record, from, to], scope) => {
    if (record === null || from === null || to === null) return []
    const { repeat, fields } = repeatOf("occurrences", record!, scope)
    return occurrences(repeat, fields, dayText(when("occurrences", from!, scope).day), dayText(when("occurrences", to!, scope).day), zoneOf(scope))
  },
  next_occurrence: ([record, after], scope) => {
    if (record === null || after === null || after === "") return null
    const { repeat, fields } = repeatOf("next_occurrence", record!, scope)
    return nextOccurrence(repeat, fields, dayText(when("next_occurrence", after!, scope).day), zoneOf(scope))
  },
  at_zone: ([x, zone], scope) => {
    if (x === null || x === "") return null
    const name = format(zone!)
    if (!isZone(name)) throw new ExprError(`at_zone(): ${zoneProblem(name)}`)
    return timeText(when("at_zone", x, scope).at, name)
  },
  date: ([x], scope) => (x === null || x === "" ? null : dayText(when("date", x, scope).day)),
  is_date: ([x], scope) => {
    if (typeof x !== "string" || x === "") return false
    try { return !!when("is_date", x, scope) } catch { return false }
  },
  add_days: ([x, n], scope) => (x === null ? null : addDays(when("add_days", x, scope), num("add_days", n!))),
  add_months: ([x, n], scope) => (x === null ? null : addMonths(when("add_months", x, scope), num("add_months", n!))),
  days_between: ([a, b], scope) => (a === null || b === null ? null : daysBetween(when("days_between", a, scope), when("days_between", b, scope))),
  day: ([x, locale], scope) => (x === null || x === undefined || x === "" ? null : dayFor(when("day", x, scope), locale === undefined || locale === null || locale === "" ? undefined : String(locale))),
  format_date: ([x, pattern], scope) => (x === null || x === "" ? null : formatDate(when("format_date", x, scope), format(pattern!))),
}

export function applyFunction(fn: string, args: Json[], scope: object): Json {
  const known = Object.hasOwn(FUNCTIONS, fn) ? FUNCTIONS[fn]! : undefined
  if (!known) throw new ExprError(`unknown function "${fn}"`)
  try {
    return known(args, scope)
  } catch (error) {
    if (error instanceof ExprError) throw error
    throw new ExprError(`${fn}() failed: ${(error as Error).message}`)
  }
}
