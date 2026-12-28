// What an import would do, row by row, decided before anything is written.
import { equal } from "../../def/expr-eval.ts"
import { convert } from "../../files/table.ts"
import type { FieldSpec, Json, KindDef, LoadedKind } from "../../types.ts"
import type { PlanRow } from "../../web/contract.ts"
import { checkValue, isBlank, linksOf } from "../fields.ts"
import { readBody, storedBody } from "../format.ts"
import { limitProblem } from "../limits/limits.ts"
import { heldBy, shareProblem, type Held, type Holding } from "../limits/share.ts"
import { linkProblem } from "../links.ts"
import { listRecords, pickKind, problemText, RecordError, type StoredRecord } from "../store.ts"
import type { Values } from "../write.ts"
import type { ImportRow } from "./read.ts"

export type { PlanRow }
type Change = NonNullable<PlanRow["changes"]>[number]
export type Planned = PlanRow & { values?: Values }

export type PlanJob = { root: string; kinds: LoadedKind[]; kind: string; rows: ImportRow[]; key?: string; delimiter?: string; /** The name of the file's first column, to say what to map. */ column?: string }

type Read = { id?: string; title?: string; status?: string; body?: string; fields: Record<string, Json> }

class Refused extends Error {}

const oneLine = (title: string) => title.replace(/[\r\n]+/g, " ").trim()

/** What people call a field. */
const label = (def: KindDef, name: string): string => {
  const spec = Object.hasOwn(def.fields, name) ? def.fields[name]! : undefined
  return (spec && "title" in spec && spec.title) || name
}

/** When no column gives the title: the first mapped field that is plain text. */
function titleStandIn(def: KindDef, rows: ImportRow[]): string | undefined {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row.values)))]
  if (names.includes("title") || names.includes(def.title_field)) return
  return names.find((name) => {
    const spec = Object.hasOwn(def.fields, name) ? def.fields[name]! : undefined
    return spec?.type === "string" && !spec.enum && !spec.format
  })
}

/** The title a row would have, from what can be read of it even when it is refused. */
function titleOf(def: KindDef, { values }: ImportRow, standIn: string | undefined): string {
  for (const name of ["title", def.title_field, standIn]) {
    const value = name === undefined ? undefined : values[name]
    if (typeof value === "string" || typeof value === "number") {
      const line = oneLine(String(value)).slice(0, 500)
      if (line) return line
    }
  }
  return ""
}

function fromCell(spec: FieldSpec, text: string, delimiter: string): Json {
  if (spec.type === "string") return text === "" ? null : text
  if (spec.type === "link") return !text.trim() ? null : spec.many ? text.split(",").map((id) => id.trim()).filter(Boolean) : text.trim()
  const read = convert(spec.type === "table" ? "json" : spec.type, text, delimiter)
  if ("problem" in read) throw new Refused(read.problem)
  return read.value
}

/** The values of a row by the types of the kind. An empty cell says nothing; a JSON `null` clears the field. */
function typed(def: KindDef, { values }: ImportRow, delimiter: string | undefined): Read {
  const out: Read = { fields: {} }
  for (const [name, raw] of Object.entries(values)) {
    if (name === "id" || name === "title" || name === "status" || name === "body") {
      if (raw === null || raw === "") continue
      if (typeof raw !== "string" && !(name === "title" && typeof raw === "number")) throw new Refused(`${name} must be text`)
      out[name] = String(raw)
      continue
    }
    const spec = def.fields[name]!
    let value: Json
    try {
      value = delimiter === undefined ? raw : fromCell(spec, String(raw), delimiter)
    } catch (error) {
      throw error instanceof Refused ? new Refused(`${label(def, name)}: ${error.message}`) : error
    }
    if (value === null && delimiter !== undefined) continue
    if (isBlank(spec, value)) value = null
    const wrong = value === null ? undefined : checkValue(spec, value)
    if (wrong) throw new Refused(`${label(def, name)} ${wrong}`)
    out.fields[name] = value
  }
  if (out.title !== undefined) {
    out.title = oneLine(out.title)
    if (out.title.length > 500) throw new Refused("title is longer than 500 characters")
  }
  out.status = out.status?.trim()
  const statuses = def.statuses.map((s) => s.id)
  if (out.status !== undefined && !statuses.includes(out.status)) throw new Refused(`status "${out.status.slice(0, 40)}" is not a status of ${def.name}: use ${statuses.join(", ")}`)
  return out
}

function links(job: PlanJob, def: KindDef, fields: Record<string, Json>) {
  for (const [name, value] of Object.entries(fields)) {
    const spec = def.fields[name]!
    if (spec.type !== "link") continue
    for (const id of linksOf(spec, value)) {
      const problem = linkProblem(job.root, job.kinds, spec.kind, id)
      if (problem) throw new Refused(`${label(def, name)}: ${problem}`)
    }
  }
}

function limits(def: KindDef, fields: Record<string, Json>) {
  for (const [name, value] of Object.entries(fields)) {
    const outside = limitProblem(def.fields[name]!, value)
    if (outside) throw new Refused(`${label(def, name)} ${outside}`)
  }
}

function created(job: PlanJob, def: KindDef, read: Read, standIn: string | undefined): Planned {
  const fields = Object.fromEntries(Object.entries(read.fields).filter(([, value]) => value !== null))
  for (const [name, spec] of Object.entries(def.fields)) {
    if (spec.required && !Object.hasOwn(fields, name) && (spec.type === "link" || spec.default === undefined)) throw new Refused(`${label(def, name)} is required`)
  }
  const from = def.title_field === "title" ? standIn : standIn ?? def.title_field
  const fallback = from === undefined ? undefined : fields[from]
  const title = read.title || (typeof fallback === "string" ? oneLine(fallback).slice(0, 500) : "")
  const columned = job.rows.some((r) => Object.hasOwn(r.values, "title") || Object.hasOwn(r.values, def.title_field))
  if (!title) throw new Refused(columned || standIn ? "a new record needs a title, and this row has none" : `a new record needs a title: --map "${job.column ?? "<column>"}=title"`)
  limits(def, fields)
  links(job, def, fields)
  // `title_field` is followed by the record itself; a stand-in it does not know of.
  const values: Values = { title: read.title || (standIn ? title : undefined), status: read.status, fields, body: read.body }
  return { row: 0, action: "create", title, values }
}

function updated(job: PlanJob, def: KindDef, record: StoredRecord, read: Read): Planned {
  if (record.broken) throw new Refused(`${record.id} does not fit its kind: openflow records check`)
  const changes: Change[] = []
  const fields: Record<string, Json> = {}
  for (const [name, value] of Object.entries(read.fields)) {
    const now = record.fields[name] ?? null
    if (equal(value, now)) continue
    if (value === null && def.fields[name]!.required) throw new Refused(`${label(def, name)} is required and cannot be emptied`)
    fields[name] = value
    changes.push({ field: name, from: now, to: value })
  }
  const values: Values = { fields }
  for (const name of ["title", "status"] as const) {
    if (read[name] === undefined || !read[name] || read[name] === record[name]) continue
    values[name] = read[name]
    changes.push({ field: name, from: record[name], to: read[name]! })
  }
  if (read.body !== undefined && readBody(storedBody(read.body)) !== record.body) {
    values.body = read.body
    changes.push({ field: "body", from: record.body, to: read.body })
  }
  limits(def, fields)
  links(job, def, fields)
  const at = { row: 0, id: record.id, title: record.title }
  return changes.length ? { ...at, action: "update", changes, values } : { ...at, action: "same" }
}

/** `share_of` over the whole import: each accepted row counts for the rows after it, as they will be written. */
function shareTally(job: PlanJob, def: KindDef): (row: Planned) => Planned {
  let held: Held | undefined
  const all = () => (held ??= heldBy(job.root, job.kinds, def))
  return (row) => {
    if (row.action !== "create" && row.action !== "update") return row
    if (!Object.values(def.fields).some((spec) => spec.type !== "link" && spec.share_of)) return row
    const at = row.action === "update" ? all().records.findIndex((r) => r.id === row.id) : -1
    const before = all().records[at]
    const { status, fields = {} } = row.values!
    const given = Object.entries(fields).map(([name, value]) => [name, value ?? null] as const)
    const defaults = before ? [] : Object.entries(def.fields).flatMap(([name, spec]) => (spec.type !== "link" && spec.default !== undefined ? [[name, spec.default] as const] : []))
    const after: Holding = {
      id: before?.id ?? `row ${row.row}`,
      status: typeof status === "string" && status ? status : before?.status ?? def.statuses[0]!.id,
      fields: Object.fromEntries([...defaults, ...Object.entries(before?.fields ?? {}), ...given]),
    }
    const wrong = shareProblem(job.root, job.kinds, def, before, after, all)
    if (wrong) throw new Refused(wrong.message.replace(" Nothing was written.", ""))
    if (before) all().records[at] = after
    else all().records.push(after)
    return row
  }
}

/** With `key` (`id`, `title` or a field), a row whose value a record has changes that record instead of making one. */
export function planImport(job: PlanJob): Planned[] {
  const def = pickKind(job.kinds, job.kind)
  const { key } = job
  const keys = ["id", "title", ...Object.keys(def.fields)]
  if (key !== undefined && !keys.includes(key)) throw new RecordError("invalid_import", `cannot match by "${key}": --key takes ${keys.join(", ")}`)
  if (key !== undefined && job.rows.length && !job.rows.some((r) => Object.hasOwn(r.values, key))) throw new RecordError("invalid_import", `--key ${key}: no column of the file is "${key}"`)
  const { records, problems } = listRecords(job.root, def.name, job.kinds)
  const unread = problems.filter((p) => p.severity === "error" && !records.some((r) => r.id === p.id))
  if (key !== undefined && unread.length) throw new RecordError("invalid_record", `a record cannot be read, so it could be made twice; fix it first:\n${unread.map(problemText).join("\n")}`)
  const found = new Map<string, StoredRecord[]>()
  const valueOf = (value: Json) => JSON.stringify(value)
  if (key !== undefined) {
    for (const record of records) {
      const value = key === "id" || key === "title" ? record[key] : record.fields[key]
      if (value === undefined || value === null) continue
      found.set(valueOf(value), [...(found.get(valueOf(value)) ?? []), record])
    }
  }
  const seen = new Map<string, number>()
  const standIn = titleStandIn(def, job.rows)
  const fits = shareTally(job, def)
  return job.rows.map((one): Planned => {
    try {
      const read = typed(def, one, job.delimiter)
      if (key === undefined) return fits({ ...created(job, def, read, standIn), row: one.row })
      const value = key === "id" ? read.id?.trim().toUpperCase() : key === "title" ? read.title : read.fields[key]
      if (value === undefined || value === null) {
        if (key === "id") return fits({ ...created(job, def, read, standIn), row: one.row })
        throw new Refused(`has no ${label(def, key)}, which --key matches by`)
      }
      const text = valueOf(value)
      const earlier = seen.get(text)
      if (earlier !== undefined) throw new Refused(`has the same ${label(def, key)} as row ${earlier}`)
      seen.set(text, one.row)
      const matching = found.get(text) ?? []
      if (matching.length > 1) throw new Refused(`${matching.map((r) => r.id).join(", ")} all have this ${label(def, key)}`)
      if (!matching.length && key === "id") throw new Refused(`there is no record ${value}: leave the id empty to make a new one`)
      return fits({ ...(matching[0] ? updated(job, def, matching[0], read) : created(job, def, read, standIn)), row: one.row })
    } catch (error) {
      if (!(error instanceof Refused) && !(error instanceof RecordError)) throw error
      const title = titleOf(def, one, standIn)
      return { row: one.row, action: "refused", message: error.message, ...(title ? { title } : {}) }
    }
  })
}
