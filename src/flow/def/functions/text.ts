// Values written out for a person: an amount, and one line of text per item of a list.
import type { Json } from "../../types.ts"
import { currencyOf } from "../value/unit.ts"
import { format, isObject } from "../expr-eval.ts"
import { ExprError } from "../expr-tokens.ts"
import { add, round } from "./add.ts"
import { formatDate, parseWhen } from "./dates.ts"

const MAX_TEXT = 4 * 1024 * 1024
const CURRENCY = /^[A-Z]{3}$/

/** Two, unless the currency has others: none for JPY, three for KWD. */
const decimalsOf = (code: string): number => (CURRENCY.test(code) ? new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits : undefined) ?? 2

/** `1,234.50 EUR`, with the decimals the currency has. What is not a code, which an agent may give, follows as written. */
export function money(amount: number, currency: Json): string {
  const given = currency === null ? "" : format(currency).trim()
  const code = /^[A-Za-z]{3}$/.test(given) ? given.toUpperCase() : ""
  const digits = decimalsOf(code)
  const text = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)
  return code || given ? `${text} ${code || given.slice(0, 20)}` : text
}

const MARKS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }

/** A value inside XML, in an element or an attribute. Characters that XML cannot hold at all are left out. */
export const xmlText = (value: Json): string => format(value).toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "").replace(/[&<>"']/g, (mark) => MARKS[mark]!)

/** The sum of the amounts in each currency, in the order they come: unlike ones are never added together. */
export function totals(items: Json[], amount: (item: Json) => Json, currency: (item: Json) => Json, instead: string): Json[] {
  const found = new Map<string, number[]>()
  for (const item of items) {
    const value = amount(item)
    if (value === null || value === "") continue
    if (typeof value !== "number") throw new ExprError(`totals() needs numbers to add, got ${JSON.stringify(value).slice(0, 60)}`)
    const code = currencyOf(currency(item)) || instead
    const amounts = found.get(code)
    if (amounts) amounts.push(value)
    else found.set(code, [value])
  }
  return [...found].map(([code, amounts]) => ({ currency: code, amount: round(add(amounts), Math.max(2, decimalsOf(code))), count: amounts.length }))
}

const PLACEHOLDER = /\{(\.|[A-Za-z_][A-Za-z0-9_.-]*)(?::(date|time|xml|money(?: +[A-Za-z_][A-Za-z0-9_.-]*)?))?(?:\|([^{}|\r\n]*))?\}/g

/** What cannot be read as asked is written as it is: a list of an agent's answers must not fail a node. */
function written(value: Json, how: string | undefined, read: (key: string) => Json, zone: string | undefined): string {
  if (how === "date" || how === "time") {
    const when = typeof value === "string" ? parseWhen(value, zone) : undefined
    // A day without a time has none to show.
    return when ? formatDate(when, how === "time" && !when.dateOnly ? "d MMM yyyy, HH:mm" : "d MMM yyyy") : format(value)
  }
  if (how === "xml") return xmlText(value)
  if (how === undefined || typeof value !== "number") return format(value)
  // `money EUR` is a code, `money currency` a key of the item.
  const unit = how.slice(5).trim()
  return money(value, CURRENCY.test(unit) || !unit ? unit : read(unit))
}

/** `{name}` takes a key of the item, `{.}` the item itself, `{name|none}` says what stands for an empty one. Each item stays on one line. */
/** `zone`: the clock a datetime is shown on. */
export function lines(items: Json[], template: string, pick: (item: Json, key: string) => Json, zone?: string): string {
  let out = ""
  for (const [i, item] of items.entries()) {
    const read = (key: string) => (key === "." ? item : pick(item, key))
    const line = template.replace(PLACEHOLDER, (_, key: string, how: string | undefined, instead = "") => written(read(key), how, read, zone).replace(/\s*[\r\n]+\s*/g, " ") || instead)
    out += i ? `\n${line}` : line
    if (out.length > MAX_TEXT) throw new ExprError("lines() gives a result that is too large")
  }
  return out
}

/** A list of maps as a Markdown table, for a document. Without `columns`, every key of the rows. */
export function mdTable(rows: Json[], columns?: string[]): string {
  const maps = rows.filter(isObject)
  const names = columns ?? [...new Set(maps.flatMap((row) => Object.keys(row)))]
  if (!names.length) return ""
  const line = (cells: string[]) => `| ${cells.map((cell) => cell.replace(/[\\|]/g, "\\$&").replace(/\s*\n\s*/g, " ")).join(" | ")} |`
  const text = [line(names), line(names.map(() => "---")), ...maps.map((row) => line(names.map((name) => format(row[name] ?? ""))))].join("\n")
  if (text.length > MAX_TEXT) throw new ExprError("md_table: the table is over 4 MB")
  return text
}

const names = (value: Json | undefined): string =>
  (Array.isArray(value) ? value : [value]).filter(isObject).map((one) => (one.name && one.address ? `${format(one.name)} <${format(one.address)}>` : format(one.address ?? one.name ?? ""))).filter(Boolean).join(", ")

function mail(x: Record<string, Json>): string {
  const files = (Array.isArray(x.attachments) ? x.attachments : []).filter(isObject).map((a) => format(a.name ?? "")).filter(Boolean)
  const head: [string, string][] = [["From", names(x.from)], ["To", names(x.to)], ["Cc", names(x.cc)], ["Date", format(x.date ?? "")], ["Subject", format(x.subject ?? "")], ["Attachments", files.join(", ")]]
  return `${head.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join("\n")}\n\n${format(x.text ?? "")}`
}

/**
 * What a `file` node read, whatever the format, as text for a prompt. `scan` stands for a scan nobody has read.
 * Nothing in it is taken for an instruction or a template: it is only written out.
 */
export function docText(x: Json, scan = "See the attached file."): string {
  if (Array.isArray(x)) {
    if (!x.length) return ""
    // The files of a `glob`, else the rows of a table.
    if (x.every((one) => isObject(one) && typeof one.path === "string" && "content" in one)) return x.map((one) => `## ${format((one as Record<string, Json>).path!)}\n\n${docText((one as Record<string, Json>).content!, scan)}`).join("\n\n")
    return x.every(isObject) ? mdTable(x) : x.map(format).join("\n")
  }
  if (!isObject(x)) return x === null ? "" : format(x)
  const text = typeof x.text === "string" ? x.text : undefined
  if (x.scanned === true) return text?.trim() ? `${text.trimEnd()}\n\n(A program read this from a scan: letters and figures may be wrong.)` : scan
  if (Array.isArray(x.sheets)) return x.sheets.filter(isObject).map((sheet) => `## ${format(sheet.name ?? "")}\n\n${docText(sheet.rows ?? [])}`).join("\n\n")
  if (text !== undefined && "subject" in x) return mail(x)
  // A page with front matter: its fields say as much as its text.
  if (typeof x.body === "string") {
    const head = Object.entries(isObject(x.front ?? null) ? (x.front as Record<string, Json>) : {}).filter(([, value]) => value !== null && value !== "").map(([name, value]) => `${name}: ${format(value)}`)
    return head.length ? `${head.join("\n")}\n\n${x.body}` : x.body
  }
  return text ?? format(x)
}
