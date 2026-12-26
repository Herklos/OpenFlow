// Filters of a list of records: which there are, how the address holds them, and the expression the server is asked.
import type { Json, KindDef } from "../../../../../src/flow/types.ts"
import { valueText } from "../../data/format.ts"
import { mineWhere, namesOf, whoFields } from "../../model/reader/me.ts"
import { fieldSpec, fieldTitle, fieldValue, isBlank, isLink, linkIds, orderedStatuses, refTitle, statusTitle, type RecordRow, type Refs } from "./records.ts"

/** By field: a value as JSON, or one of the words below with a colon before it. */
export type Filters = Record<string, string>
export type Choice = { value: string; label: string }
export type Filterable = { name: string; title: string; choices: Choice[] }

/** Not a field: the records in the name of who reads the page. */
export const MINE = ":mine"
const NONE: Choice = { value: ":none", label: "Not set" }
const DATES: Choice[] = [{ value: ":past", label: "In the past" }, { value: ":week", label: "Next 7 days" }, { value: ":month", label: "Next 30 days" }, { value: ":set", label: "Any date" }, NONE]
const LATE: Choice = { value: ":late", label: "Late" }
/** A text field with more values than this is searched, not picked from. */
const MOST = 30

export function readFilters(kind: KindDef, text: string | undefined): Filters {
  const known = [...new URLSearchParams(text ?? "")].filter(([name]) => name === "status" || name === MINE || Object.hasOwn(kind.fields, name))
  return Object.fromEntries(known)
}

export const writeFilters = (filters: Filters): string | undefined => new URLSearchParams(filters).toString() || undefined

export function filterables(kind: KindDef, records: RecordRow[], refs: Refs): Filterable[] {
  const out: Filterable[] = [{ name: "status", title: "Status", choices: orderedStatuses(kind).map((s) => ({ value: JSON.stringify(s.id), label: statusTitle(kind, s.id) })) }]
  for (const [name, spec] of Object.entries(kind.fields)) {
    if (name === "title" || name === "status") continue
    const title = fieldTitle(kind, name)
    if (isLink(spec)) {
      const ids = [...new Set(records.flatMap((record) => linkIds(fieldValue(record, name))))]
      if (ids.length) out.push({ name, title, choices: [...ids.map((id) => ({ value: JSON.stringify(id), label: refTitle(refs, id) })).sort(byLabel), NONE] })
    } else if (spec.format === "date" || spec.format === "datetime") {
      out.push({ name, title, choices: spec.deadline ? [LATE, ...DATES] : DATES })
    } else if (spec.type === "boolean") {
      out.push({ name, title, choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] })
    } else if (spec.enum) {
      out.push({ name, title, choices: [...spec.enum.map((value) => ({ value: JSON.stringify(value), label: valueText(value, spec) })), NONE] })
    } else if (spec.type === "string" && !spec.format) {
      const values = [...new Set(records.map((record) => fieldValue(record, name)).filter((value): value is string => typeof value === "string" && !isBlank(value)))]
      // As many values as records is a name or a remark, and a list of those filters nothing.
      if (values.length > 1 && values.length <= MOST && values.length < records.length && values.every((v) => v.length <= 60)) {
        out.push({ name, title, choices: [...values.map((value) => ({ value: JSON.stringify(value), label: value })).sort(byLabel), NONE] })
      }
    }
  }
  return out
}

const byLabel = (a: Choice, b: Choice) => a.label.localeCompare(b.label, undefined, { numeric: true })

function condition(kind: KindDef, name: string, value: string): string | undefined {
  const field = `record.${name}`
  const spec = fieldSpec(kind, name)
  if (value === ":none") return isLink(spec) && spec.many ? `(${field} == null || len(${field}) == 0)` : `(${field} == null || ${field} == "")`
  if (value === ":set") return `${field} != null`
  if (value === ":past") return `(${field} != null && date(${field}) < today())`
  if (value === ":late") {
    const done = kind.statuses.filter((s) => s.done).map((s) => `record.status != ${JSON.stringify(s.id)}`)
    return `(${[`${field} != null`, `date(${field}) < today()`, ...done].join(" && ")})`
  }
  if (value === ":week" || value === ":month") return `(${field} != null && date(${field}) >= today() && date(${field}) <= add_days(today(), ${value === ":week" ? 7 : 30}))`
  let plain: Json
  try { plain = JSON.parse(value) as Json } catch { return }
  if (plain !== null && typeof plain === "object") return
  if (isLink(spec) && spec.many) return `(${field} != null && contains(${field}, ${JSON.stringify(plain)}))`
  // An unticked box is often not in the file.
  return plain === false ? `${field} != true` : `${field} == ${JSON.stringify(plain)}`
}

/** `only` is an expression given in the address, by a link from a chart. */
export function whereOf(kind: KindDef, filters: Filters, only?: string, me = ""): string | undefined {
  const parts = Object.entries(filters).flatMap(([name, value]) => (name === MINE ? mineWhere(kind, me) : condition(kind, name, value)) ?? [])
  return [...(only ? [`(${only})`] : []), ...parts].join(" && ") || undefined
}

/** Values a new record starts with, so that it shows up in the list it was added from. */
export function startValues(kind: KindDef, filters: Filters, me = ""): Record<string, Json> {
  return Object.fromEntries(Object.entries(filters).flatMap(([name, value]) => {
    if (name === MINE) {
      const [field] = whoFields(kind)
      return field && namesOf(me).length ? [[field, me.split(",")[0]!.trim()]] : []
    }
    if (value.startsWith(":")) return []
    try { return [[name, JSON.parse(value) as Json]] } catch { return [] }
  }))
}

export function filterText(fields: Filterable[], name: string, value: string): string {
  const field = fields.find((f) => f.name === name)
  return `${field?.title ?? name}: ${field?.choices.find((c) => c.value === value)?.label ?? value.replace(/^"|"$/g, "")}`
}
