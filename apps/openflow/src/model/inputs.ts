import type { InputSpec, Json } from "../../../../src/flow/types.ts"
import { choiceText } from "../data/format.ts"
import { coerceTable, errorText, isTable, startTable } from "../forms/rows.ts"

/** Raw form state. A missing key means the person left the field alone. A list is held as JSON text. */
export type FormValues = Record<string, string | boolean>
export type Coerced = { inputs: Record<string, Json>; errors: Record<string, string> }

export const isList = (spec: InputSpec): boolean => spec.type === "json" && spec.format === "list" && !spec.enum
const isDuration = (spec: InputSpec): boolean => spec.type === "number" && spec.format === "duration" && !spec.enum
const isMoment = (spec: InputSpec): boolean => spec.type === "string" && spec.format === "datetime" && !spec.enum

/** The entries of a list field as the form holds it. */
export function listEntries(raw: string | boolean | undefined): string[] {
  if (typeof raw !== "string" || !raw) return []
  try {
    const found = JSON.parse(raw) as unknown
    return Array.isArray(found) ? found.map((item) => (typeof item === "string" ? item : JSON.stringify(item))) : []
  } catch {
    return []
  }
}

const UNITS: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 }

/** "1h 30m", "90s" or a bare number of seconds. Undefined when it is none of these. */
export function parseDuration(text: string): number | undefined {
  const value = text.trim().toLowerCase()
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value)
  const part = /(\d+(?:\.\d+)?) ?([dhms]) */y
  let seconds = 0
  let read = 0
  for (let found = part.exec(value); found; found = part.exec(value)) {
    seconds += Number(found[1]) * UNITS[found[2]!]!
    read = part.lastIndex
  }
  return value && read === value.length ? Math.round(seconds * 1000) / 1000 : undefined
}

export function durationInput(seconds: number): string {
  let rest = seconds
  const parts: string[] = []
  for (const [unit, size] of Object.entries(UNITS)) {
    const count = unit === "s" ? rest : Math.floor(rest / size)
    if (count) parts.push(`${count}${unit}`)
    rest -= count * size
  }
  return parts.join(" ") || "0s"
}

const two = (n: number): string => String(n).padStart(2, "0")
const ZONED = /T.*(Z|[+-]\d{2}:?\d{2})$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A moment with a time zone, as the reader's clock says it, which is what a datetime field holds. */
function localMoment(value: string): string {
  const at = new Date(value)
  if (!ZONED.test(value) || Number.isNaN(at.getTime())) return value
  const seconds = at.getSeconds() ? `:${two(at.getSeconds())}` : ""
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}${seconds}`
}

/** What is sent keeps the reader's offset, so the host cannot read the time as its own. */
function zonedMoment(value: string): string {
  const found = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/.exec(value)
  if (!found) return value
  const east = -new Date(value).getTimezoneOffset()
  if (Number.isNaN(east)) return value
  const ahead = Math.abs(east)
  return `${found[1]}${found[2] ?? ":00"}${east < 0 ? "-" : "+"}${two(Math.floor(ahead / 60))}:${two(ahead % 60)}`
}

const show = (spec: InputSpec, value: Json): string => {
  if (isTable(spec)) return startTable(spec)
  if (spec.enum) return JSON.stringify(value)
  if (spec.type === "json") return JSON.stringify(value, null, isList(spec) ? undefined : 2)
  if (isDuration(spec) && typeof value === "number" && value >= 0) return durationInput(value)
  // A deadline that holds only a day is due when it is over; a date and time field cannot show a day.
  if (isMoment(spec)) return (spec as { deadline?: boolean }).deadline && DAY.test(String(value)) ? `${String(value)}T23:59` : localMoment(String(value))
  return String(value)
}

export function initialForm(specs: Record<string, InputSpec>): FormValues {
  const form: FormValues = {}
  for (const [name, spec] of Object.entries(specs)) {
    if (spec.default === undefined) continue
    form[name] = spec.type === "boolean" && !spec.enum ? Boolean(spec.default) : show(spec, spec.default)
  }
  return form
}

/** Choices for an enum input. The value is JSON text so the type survives a <select>. */
export function enumOptions(spec: InputSpec): { value: string; label: string }[] {
  const options = (spec.enum ?? []).map((item) => ({ value: JSON.stringify(item), label: typeof item === "string" ? choiceText(item) : JSON.stringify(item) }))
  if (spec.default === undefined) options.unshift({ value: "", label: spec.required ? "Choose one" : "Not set" })
  return options
}

/** A typed number, or undefined. One comma before one or two digits is a decimal point; "1,500" could mean two amounts and is refused. */
export function parseNumber(text: string): number | undefined {
  const plain = text.trim()
  const n = plain ? Number(/^-?(\d+,\d{1,2}|0,\d+)$/.test(plain) ? plain.replace(",", ".") : plain) : NaN
  return Number.isFinite(n) ? n : undefined
}

const amount = (n: number, spec: InputSpec): string => {
  if (isDuration(spec)) return durationInput(n)
  return `${n}${spec.format === "percent" ? "%" : spec.unit ? ` ${spec.unit}` : ""}`
}

/** "From 0 to 10 kg", as a hint before anything is wrong and as the error after it. Empty without limits. */
export function limitText(spec: InputSpec): string {
  const { min, max } = spec
  if (min !== undefined && max !== undefined) return `From ${amount(min, spec)} to ${amount(max, spec)}`
  return min !== undefined ? `${amount(min, spec)} or more` : max !== undefined ? `${amount(max, spec)} or less` : ""
}

const outside = (n: number, { min, max }: InputSpec): boolean => (min !== undefined && n < min) || (max !== undefined && n > max)

/** The errors of the fields that were not touched since: typing in a field takes its error away. */
export function untouched(errors: Record<string, string>, before: Record<string, unknown>, after: Record<string, unknown>): Record<string, string> {
  const left = Object.entries(errors).filter(([name]) => before[name] === after[name])
  return left.length === Object.keys(errors).length ? errors : Object.fromEntries(left)
}

export function coerceForm(specs: Record<string, InputSpec>, form: FormValues): Coerced {
  const inputs: Record<string, Json> = {}
  const errors: Record<string, string> = {}
  for (const [name, spec] of Object.entries(specs)) {
    const raw = form[name]
    const missing = raw === undefined || (typeof raw === "string" && raw.trim() === "")
    if (isTable(spec)) {
      const { value, errors: wrong } = coerceTable(spec, raw)
      if (Object.keys(wrong).length) errors[name] = errorText(spec, wrong)
      else if (value.length) inputs[name] = value
      else if (spec.required) errors[name] = "Add at least one row"
      else if (spec.default !== undefined) inputs[name] = []
    } else if (missing) {
      // A required boolean left off means false: a switch always shows a value.
      if (spec.type === "boolean" && !spec.enum) { if (spec.required) inputs[name] = false }
      else if (spec.required && spec.default === undefined) errors[name] = "Required"
    } else if (spec.enum) {
      const found = spec.enum.find((item) => JSON.stringify(item) === raw)
      if (found === undefined) errors[name] = "Pick one of the choices"
      else inputs[name] = found
    } else if (spec.type === "boolean") inputs[name] = raw === true || raw === "true"
    else if (isDuration(spec)) {
      const seconds = parseDuration(String(raw))
      if (seconds === undefined) errors[name] = "Enter a time such as 1h 30m, 45s or 2d"
      else if (outside(seconds, spec)) errors[name] = `Must be: ${limitText(spec).replace(/^From/, "from")}`
      else inputs[name] = seconds
    } else if (spec.type === "number") {
      const n = parseNumber(String(raw))
      if (n === undefined) errors[name] = "Enter a number such as 1250 or 12.5"
      else if (outside(n, spec)) errors[name] = `Must be: ${limitText(spec).replace(/^From/, "from")}`
      else inputs[name] = n
    } else if (isList(spec)) {
      const entries = listEntries(raw).map((item) => item.trim()).filter(Boolean)
      if (entries.length) inputs[name] = entries
      else if (spec.required) errors[name] = "Required"
      // Emptied on purpose: send the empty list, or the default would come back.
      else if (spec.default !== undefined) inputs[name] = []
    } else if (spec.type === "json") {
      try {
        inputs[name] = JSON.parse(String(raw)) as Json
      } catch (problem) {
        errors[name] = `Not valid JSON. ${(problem as Error).message}`
      }
    } else inputs[name] = isMoment(spec) ? zonedMoment(String(raw)) : String(raw)
  }
  return { inputs, errors }
}
