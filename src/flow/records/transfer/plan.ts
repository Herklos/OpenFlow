// What an import would do, row by row, decided before anything is written.
import { equal } from "../../def/expr-eval.ts"
import { convert } from "../../files/table.ts"
import type { FieldSpec, Json, KindDef, LoadedKind } from "../../types.ts"
import type { PlanRow } from "../../web/contract.ts"
import { checkValue, linksOf } from "../fields.ts"
import { readBody, storedBody } from "../format.ts"
import { linkProblem } from "../links.ts"
import { listRecords, pickKind, problemText, RecordError, type StoredRecord } from "../store.ts"
import type { Values } from "../write.ts"
import type { ImportRow } from "./read.ts"

export type { PlanRow }
type Change = NonNullable<PlanRow["changes"]>[number]
export type Planned = PlanRow & { values?: Values }

export type PlanJob = { root: string; kinds: LoadedKind[]; kind: string; rows: ImportRow[]; key?: string; delimiter?: string }

type Read = { id?: string; title?: string; status?: string; body?: string; fields: Record<string, Json> }

class Refused extends Error {}

const oneLine = (title: string) => title.replace(/[\r\n]+/g, " ").trim()

function fromCell(spec: FieldSpec, text: string, delimiter: string): Json {
  if (spec.type === "string") return text === "" ? null : text
  if (spec.type === "link") return !text.trim() ? null : spec.many ? text.split(",").map((id) => id.trim()).filter(Boolean) : text.trim()
  const read = convert(spec.type, text, delimiter)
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
      throw error instanceof Refused ? new Refused(`${name}: ${error.message}`) : error
    }
    if (value === null && delimiter !== undefined) continue
    const wrong = value === null ? undefined : checkValue(spec, value)
    if (wrong) throw new Refused(`${name} ${wrong}`)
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
      if (problem) throw new Refused(`${name}: ${problem}`)
    }
  }
}

function created(job: PlanJob, def: KindDef, read: Read): Planned {
  const fields = Object.fromEntries(Object.entries(read.fields).filter(([, value]) => value !== null))
  for (const [name, spec] of Object.entries(def.fields)) {
    if (spec.required && !Object.hasOwn(fields, name) && (spec.type === "link" || spec.default === undefined)) throw new Refused(`${name} is required`)
  }
  const fallback = def.title_field === "title" ? undefined : fields[def.title_field]
  const title = read.title || (typeof fallback === "string" ? oneLine(fallback) : "")
  if (!title) throw new Refused(`a new record needs a title: give ${def.title_field === "title" ? "title" : `title or ${def.title_field}`}`)
  links(job, def, fields)
  const values: Values = { title: read.title, status: read.status, fields, body: read.body }
  return { row: 0, action: "create", title, values }
}

function updated(job: PlanJob, def: KindDef, record: StoredRecord, read: Read): Planned {
  if (record.broken) throw new Refused(`${record.id} does not fit its kind: openflow records check`)
  const changes: Change[] = []
  const fields: Record<string, Json> = {}
  for (const [name, value] of Object.entries(read.fields)) {
    const now = record.fields[name] ?? null
    if (equal(value, now)) continue
    if (value === null && def.fields[name]!.required) throw new Refused(`${name} is required and cannot be emptied`)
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
  links(job, def, fields)
  const at = { row: 0, id: record.id, title: record.title }
  return changes.length ? { ...at, action: "update", changes, values } : { ...at, action: "same" }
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
  return job.rows.map((one): Planned => {
    try {
      const read = typed(def, one, job.delimiter)
      if (key === undefined) return { ...created(job, def, read), row: one.row }
      const value = key === "id" ? read.id?.trim().toUpperCase() : key === "title" ? read.title : read.fields[key]
      if (value === undefined || value === null) {
        if (key === "id") return { ...created(job, def, read), row: one.row }
        throw new Refused(`has no ${key}, which --key matches by`)
      }
      const text = valueOf(value)
      const earlier = seen.get(text)
      if (earlier !== undefined) throw new Refused(`has the same ${key} as row ${earlier}`)
      seen.set(text, one.row)
      const matching = found.get(text) ?? []
      if (matching.length > 1) throw new Refused(`${matching.map((r) => r.id).join(", ")} all have this ${key}`)
      if (!matching.length && key === "id") throw new Refused(`there is no record ${value}: leave the id empty to make a new one`)
      return { ...(matching[0] ? updated(job, def, matching[0], read) : created(job, def, read)), row: one.row }
    } catch (error) {
      if (!(error instanceof Refused) && !(error instanceof RecordError)) throw error
      return { row: one.row, action: "refused", message: error.message }
    }
  })
}
