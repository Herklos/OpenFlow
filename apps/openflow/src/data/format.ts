// How a value reads in one line: table cells, cards and calendars say it the same way (docs/UI.md, "Reusable parts").
import type { Json, Look } from "../../../../src/flow/types.ts"

/** The page is in English, so its dates and numbers are too, whatever the browser is set to. */
const LOCALE = "en-GB"

const MAX_LINE = 200
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

/** `publish_on` reads "Publish on". Acronyms keep their capitals. */
export function plainName(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[_\-\s]+/).filter(Boolean)
  const text = words.map((word) => (/^[A-Z][a-z0-9]*$/.test(word) ? word.toLowerCase() : word)).join(" ")
  return text ? text[0]!.toUpperCase() + text.slice(1) : name
}

/** A choice as words: `to_pay` reads "To pay". A value with capitals, digits or dots is a name and stays as written. */
export const choiceText = (value: string): string => (/^[a-z]+([_-][a-z]+)*$/.test(value) ? plainName(value) : value)

const isChoice = (look: Look | undefined): boolean => Array.isArray((look as { enum?: unknown } | undefined)?.enum)

/** Whether a column of such values is set to the right. */
export function isNumeric(look: Look | undefined, value: Json | undefined): boolean {
  const format = look?.format
  if (format === "date" || format === "datetime") return false
  if (typeof value === "number") return true
  return (value === null || value === undefined) && (format === "money" || format === "percent" || format === "duration")
}

/** A span of seconds: "1h 30m", "2d 4h", "45s". */
export function durationWords(seconds: number): string {
  if (!Number.isFinite(seconds)) return String(seconds)
  if (seconds < 0) return `-${durationWords(-seconds)}`
  let rest = Math.round(seconds * 1000) / 1000
  const parts: string[] = []
  for (const [unit, size] of [["d", 86400], ["h", 3600], ["m", 60]] as const) {
    const count = Math.floor(rest / size)
    if (count) parts.push(`${count}${unit}`)
    rest -= count * size
  }
  rest = Math.round(rest * 1000) / 1000
  if (rest || !parts.length) parts.push(`${rest}s`)
  return parts.join(" ")
}

export function moneyText(value: number, code: string | undefined): string {
  if (code) {
    try {
      return new Intl.NumberFormat(LOCALE, { style: "currency", currency: code }).format(value)
    } catch {
      return `${numberText(value)} ${code}`
    }
  }
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
}

export const numberText = (value: number): string => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 6 }).format(value)

/** A date alone is a day on the calendar, not a moment: it is never moved into the reader's time zone. */
export function dateText(value: string, format: "date" | "datetime"): string | undefined {
  const day = DATE_ONLY.exec(value)
  if (day) {
    const at = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])))
    if (at.getUTCMonth() !== Number(day[2]) - 1) return
    return new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" }).format(at)
  }
  if (!DATE_TIME.test(value)) return
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return
  return new Intl.DateTimeFormat(LOCALE, format === "date" ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" }).format(at)
}

const oneLine = (text: string): string => {
  const line = text.slice(0, MAX_LINE * 4).replace(/\s+/g, " ").trim()
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line
}

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`

/** An object in a few words: what it calls itself, else how many values it has. */
function summary(value: { [key: string]: Json }): string {
  for (const key of ["title", "name", "label", "id"]) {
    const found = Object.hasOwn(value, key) ? value[key] : undefined
    if (typeof found === "string" && found.trim()) return oneLine(found)
  }
  const size = Object.keys(value).length
  return size ? count(size, "value") : "Empty"
}

export function valueText(value: Json | undefined, look?: Look): string {
  if (value === null || value === undefined) return "None"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  const format = look?.format
  const unit = look?.unit
  if (typeof value === "number") {
    if (format === "money") return moneyText(value, unit)
    if (format === "percent") return `${numberText(value)}%`
    if (format === "duration") return durationWords(value)
    return unit ? `${numberText(value)} ${unit}` : String(value)
  }
  if (typeof value === "string") {
    if (!value.trim()) return "Empty"
    if (isChoice(look)) return choiceText(value)
    if (format === "date" || format === "datetime" || DATE_ONLY.test(value)) {
      const said = dateText(value, format === "datetime" ? "datetime" : "date")
      if (said) return said
    }
    return oneLine(unit ? `${value} ${unit}` : value)
  }
  if (Array.isArray(value)) {
    if (!value.length) return "None"
    if (value.some((item) => item !== null && typeof item === "object")) return count(value.length, "item")
    return oneLine(value.slice(0, 50).map((item) => valueText(item, unit ? { unit } : undefined)).join(", "))
  }
  return summary(value)
}
