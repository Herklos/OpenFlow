// Values written out for a person: an amount, and one line of text per item of a list.
import type { Json } from "../../types.ts"
import { format } from "../expr-eval.ts"
import { ExprError } from "../expr-tokens.ts"
import { formatDate, parseWhen } from "./dates.ts"

const MAX_TEXT = 4 * 1024 * 1024
const CURRENCY = /^[A-Z]{3}$/

/** `1,234.50 EUR`, with the decimals the currency has. Without a currency, two. */
export function money(amount: number, currency: Json): string {
  const code = currency === null ? "" : format(currency)
  if (code && !CURRENCY.test(code)) throw new ExprError(`money() takes a currency code of three capital letters such as EUR, got ${JSON.stringify(code.slice(0, 20))}`)
  const digits = (code ? new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits : undefined) ?? 2
  const text = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)
  return code ? `${text} ${code}` : text
}

const PLACEHOLDER = /\{(\.|[A-Za-z_][A-Za-z0-9_.-]*)(?::(date|money(?: +[A-Za-z_][A-Za-z0-9_.-]*)?))?\}/g

/** What cannot be read as asked is written as it is: a list of an agent's answers must not fail a node. */
function written(value: Json, how: string | undefined, read: (key: string) => Json): string {
  if (how === "date") {
    const when = typeof value === "string" ? parseWhen(value) : undefined
    return when ? formatDate(when, "d MMM yyyy") : format(value)
  }
  if (how === undefined || typeof value !== "number") return format(value)
  // `money EUR` is a code, `money currency` a key of the item.
  const unit = how.slice(5).trim()
  const code = CURRENCY.test(unit) || !unit ? unit : format(read(unit))
  return money(value, CURRENCY.test(code) ? code : null)
}

/** `{name}` takes a key of the item, `{.}` the item itself. Each item stays on one line. */
export function lines(items: Json[], template: string, pick: (item: Json, key: string) => Json): string {
  let out = ""
  for (const [i, item] of items.entries()) {
    const read = (key: string) => (key === "." ? item : pick(item, key))
    const line = template.replace(PLACEHOLDER, (_, key: string, how: string | undefined) => written(read(key), how, read).replace(/\s*[\r\n]+\s*/g, " "))
    out += i ? `\n${line}` : line
    if (out.length > MAX_TEXT) throw new ExprError("lines() gives a result that is too large")
  }
  return out
}
