// `title`, `format` and `unit`: how a value is shown and asked for.
import type { Format, InputSpec, Json, Look, OutputSchema } from "../../types.ts"
import { at, type Reader } from "../check.ts"

export const FORMATS: readonly Format[] = ["multiline", "markdown", "code", "diff", "date", "datetime", "duration", "email", "url", "money", "percent", "list"]
const NUMERIC: ReadonlySet<Format> = new Set(["duration", "money", "percent"])

/** `list` is what holds a list: `json` for an input, `array` for an output. Without `type` any format suits. */
export function looks(reader: Reader, type?: string, list?: "json" | "array"): Look {
  const look: Look = {}
  const title = reader.string("title")
  if (title !== undefined) look.title = title
  const format = reader.get("format")
  if (format !== undefined) {
    const path = at(reader.path, "format")
    if (!FORMATS.includes(format as Format)) reader.problems.error(path, `unknown format ${JSON.stringify(format)}: use ${FORMATS.join(", ")}`)
    else {
      const needs = format === "list" ? list : NUMERIC.has(format as Format) ? "number" : "string"
      if (type !== undefined && needs !== undefined && type !== needs) reader.problems.error(path, `format ${String(format)} needs type ${needs}, not ${type}`)
      else look.format = format as Format
    }
  }
  const unit = reader.string("unit")
  if (unit !== undefined) {
    if (look.format === "money" && !/^[A-Z]{3}$/.test(unit)) reader.problems.error(at(reader.path, "unit"), "with format money it is a currency code of three capital letters, such as EUR")
    else look.unit = unit
  }
  return look
}

/** A real day written `YYYY-MM-DD`. */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

export function isDateTime(text: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})[Tt ]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?([Zz]|[+-]([01]\d|2[0-3]):?[0-5]\d)?$/.exec(text)
  return !!match && isDay(match[1]!)
}

function isWebAddress(text: string): boolean {
  if (/\s/.test(text) || !/^https?:\/\//i.test(text)) return false
  try { return !!new URL(text).host } catch { return false }
}

const CHECKS: Partial<Record<Format, [(text: string) => boolean, string]>> = {
  date: [isDay, "a date as YYYY-MM-DD"],
  datetime: [isDateTime, "a date and time such as 2026-03-01T14:30 (ISO 8601)"],
  email: [(text) => /^[^\s@<>,;]+@[^\s@<>,;]+$/.test(text), "an email address"],
  url: [isWebAddress, "an http or https address"],
}

/** Why a value given by a person or a trigger does not fit its format. Only these four formats are checked; an optional value may be empty. */
export function formatProblem(spec: Pick<InputSpec, "format" | "required">, value: Json): string | undefined {
  const check = spec.format === undefined ? undefined : CHECKS[spec.format]
  if (!check || typeof value !== "string" || (value === "" && !spec.required)) return
  if (!check[0](value)) return `must be ${check[1]}, got ${JSON.stringify(value.slice(0, 80))}`
}

function hint({ format, unit }: Look): string | undefined {
  if (format === "date") return "YYYY-MM-DD"
  if (format === "datetime") return "ISO 8601 date and time"
  if (format === "duration") return "in seconds"
  if (format === "money") return unit ? `an amount in ${unit}` : "an amount of money"
  if (format === "percent") return "a percentage, 0 to 100"
  if (format === "email") return "an email address"
  if (format === "url") return "an http or https URL"
  if (format === "markdown") return "Markdown"
  if (format === "diff") return "a unified diff"
  return unit ? `in ${unit}` : undefined
}

/** The schema a model is shown: `format` and `unit` are not JSON Schema, so they become words in `description`. */
export function promptSchema(schema: OutputSchema): OutputSchema {
  const { format, unit, properties, items, ...rest } = schema
  const out: OutputSchema = { ...rest }
  const about = hint({ format, unit })
  if (about) out.description = out.description ? `${out.description} (${about})` : about
  if (properties) out.properties = Object.fromEntries(Object.entries(properties).map(([name, child]) => [name, promptSchema(child)]))
  if (items) out.items = promptSchema(items)
  return out
}
