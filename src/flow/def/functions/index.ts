// The functions of expressions beyond the text basics of expr-eval.ts. Each is total or fails naming itself.
import { addWorkdays, calendarOf, isWorkday, workdaysBetween } from "../../calendar/work.ts"
import { cited } from "../../knowledge/cite.ts"
import type { Json } from "../../types.ts"
import { equal, format, isObject, member } from "../expr-eval.ts"
import { ExprError } from "../expr-tokens.ts"
import { clockOf } from "./clock.ts"
import { lines, mdTable, money } from "./text.ts"
import { addDays, addMonths, dayFor, dayOf, dayText, daysBetween, formatDate, readWhen, timeText } from "./dates.ts"

export const MAX_ITEMS = 10_000
const MAX_STRING = 4 * 1024 * 1024

const kind = (value: Json) => value === null ? "nothing" : Array.isArray(value) ? "a list" : typeof value === "object" ? "a map" : `a ${typeof value}`

function bounded(fn: string, list: Json[]): Json[] {
  if (list.length > MAX_ITEMS) throw new ExprError(`${fn}() takes at most ${MAX_ITEMS} items, got ${list.length}`)
  return list
}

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

/** Half away from zero, on the decimal digits, so that 1.005 gives 1.01. */
function round(x: number, digits: number): number {
  const shift = (value: number, by: number) => {
    const [mantissa, exponent = "0"] = String(value).split("e")
    return Number(`${mantissa}e${Number(exponent) + by}`)
  }
  return Math.sign(x) * shift(Math.round(shift(Math.abs(x), digits)), -digits)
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

const FUNCTIONS: Record<string, (args: Json[], scope: object) => Json> = {
  sum: ([x]) => finite(numbers("sum", x!).reduce((total, n) => total + n, 0)),
  avg: ([x]) => {
    const all = numbers("avg", x!)
    return all.length ? finite(all.reduce((total, n) => total + n, 0) / all.length) : null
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
  lines: ([x, template]) => lines(list("lines", x!), format(template!), pick),
  md_table: ([x, columns]) => mdTable(list("md_table", x!), columns === undefined ? undefined : list("md_table", columns).map(format)),
  cited: ([x, passages]) => cited(format(x!), list("cited", passages!)),
  values: ([x]) => (isObject(x) ? bounded("values", Object.values(x)) : []),
  replace: ([x, from, to]) => replace(format(x!), format(from!), format(to!)),
  slug: ([x]) => slug(format(x!)),
  is_workday: ([x], scope) => (x === null || x === "" ? null : isWorkday(calendarOf(scope), readWhen("is_workday", x))),
  add_workdays: ([x, n], scope) => (x === null ? null : addWorkdays(calendarOf(scope), readWhen("add_workdays", x), num("add_workdays", n!))),
  workdays_between: ([a, b], scope) => (a === null || b === null ? null : workdaysBetween(calendarOf(scope), readWhen("workdays_between", a), readWhen("workdays_between", b))),
  today: (_, scope) => dayText(dayOf(clockOf(scope))),
  now: (_, scope) => timeText(clockOf(scope)),
  date: ([x]) => (x === null || x === "" ? null : dayText(readWhen("date", x).day)),
  is_date: ([x]) => {
    if (typeof x !== "string" || x === "") return false
    try { return !!readWhen("is_date", x) } catch { return false }
  },
  add_days: ([x, n]) => (x === null ? null : addDays(readWhen("add_days", x), num("add_days", n!))),
  add_months: ([x, n]) => (x === null ? null : addMonths(readWhen("add_months", x), num("add_months", n!))),
  days_between: ([a, b]) => (a === null || b === null ? null : daysBetween(readWhen("days_between", a), readWhen("days_between", b))),
  day: ([x, locale]) => (x === null || x === undefined || x === "" ? null : dayFor(readWhen("day", x), locale === undefined || locale === null || locale === "" ? undefined : String(locale))),
  format_date: ([x, pattern]) => (x === null || x === "" ? null : formatDate(readWhen("format_date", x), format(pattern!))),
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
