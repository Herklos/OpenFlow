// The one place a record value is checked against its field, and read from text typed by a person.
import { equal } from "../def/expr-eval.ts"
import { RHYTHMS, rhythm } from "../calendar/repeat.ts"
import { matchesType } from "../def/output.ts"
import { formatProblem, isDay } from "../def/value/look.ts"
import type { FieldSpec, Json } from "../types.ts"

/** Names that `record.<name>` and the front matter use themselves. `title` and `status` are set like fields. */
export const RESERVED = ["id", "kind", "title", "status", "body", "created_at", "updated_at", "updated_by", "fields", "hash"]

export const RECORD_ID = /^[A-Z][A-Z0-9]{0,9}-[1-9][0-9]{0,11}$/

export const isEmpty = (value: Json | undefined): boolean => value === undefined || value === null
/** Says nothing, for a field the kind does not list: nobody has to look at it. */
export const isNothing = (value: Json | undefined): boolean => isEmpty(value) || value === "" || (Array.isArray(value) && !value.length)

/** `''` in a link, a number, a yes/no, a date or a choice says nothing: the field is empty. A text keeps it. */
export function isBlank(spec: FieldSpec | undefined, value: Json | undefined): boolean {
  if (value !== "" || !spec) return false
  if (spec.type === "link" || spec.type === "number" || spec.type === "boolean") return true
  return spec.format === "date" || spec.format === "datetime" || (!!spec.enum && !spec.enum.includes(""))
}

const linkProblem = (value: Json): string | undefined =>
  typeof value === "string" && RECORD_ID.test(value) ? undefined : "must be a record id such as INV-1"

/** What is wrong with a value that is present, or nothing. Whether a linked record exists is checked by the store. */
export function checkValue(spec: FieldSpec, value: Json): string | undefined {
  if (spec.type === "link") {
    if (!spec.many) return linkProblem(value)
    return Array.isArray(value) && value.every((item) => !linkProblem(item)) ? undefined : "must be a list of record ids such as [INV-1]"
  }
  if (!matchesType(spec.type, value)) return `must be ${spec.type === "json" ? "JSON" : `a ${spec.type}`}, not ${JSON.stringify(value)?.slice(0, 60)}`
  if (spec.enum && !spec.enum.some((option) => equal(option, value))) return `must be one of ${spec.enum.map((option) => JSON.stringify(option)).join(", ")}`
  if (spec.rhythm && value !== "" && !rhythm(value)) return `must be ${RHYTHMS}, not ${JSON.stringify(value)?.slice(0, 60)}`
  // A deadline may be a day in place of a time, as records made before it had one hold: it is due when that day is over.
  if (spec.deadline && spec.format === "datetime" && typeof value === "string" && isDay(value)) return
  return formatProblem(spec, value)
}

export const linksOf = (spec: FieldSpec, value: Json | undefined): string[] =>
  spec.type !== "link" || isEmpty(value) ? [] : [value!].flat().filter((item): item is string => typeof item === "string")

/** A `name=value` from a command line. An empty value clears the field. What cannot be read is left as text for `checkValue` to name. */
export function fromText(spec: FieldSpec, text: string): Json {
  if (text === "") return null
  if (spec.type === "string") return text
  if (spec.type === "link") return spec.many ? text.split(",").map((part) => part.trim()).filter(Boolean) : text
  if (spec.type === "number") return text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text
  if (spec.type === "boolean") return text === "true" ? true : text === "false" ? false : text
  try { return JSON.parse(text) as Json } catch { return text }
}
