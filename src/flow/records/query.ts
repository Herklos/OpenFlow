// Choosing and ordering records: `where` in the expression language with `record` in scope, sort, limit, and search.
import { didYouMean } from "../def/check.ts"
import { evaluate, truthy } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import type { Json, KindDef } from "../types.ts"
import { RESERVED } from "./fields.ts"
import { idNumber, RecordError, type StoredRecord } from "./store.ts"

/** `record.<name>`: the fields, and what every record has. */
export const recordView = (r: StoredRecord): Record<string, Json> =>
  ({ ...r.fields, id: r.id, kind: r.kind, title: r.title, status: r.status, body: r.body, created_at: r.created_at, updated_at: r.updated_at, updated_by: r.updated_by, fields: r.fields })

/** A mistyped field name would match nothing without a word. `defs` are the kinds that are searched. */
export function unknownFields(where: string, defs: KindDef[]): string | undefined {
  const known = [...new Set([...RESERVED, ...defs.flatMap((def) => Object.keys(def.fields))])]
  for (const ref of references(where)) {
    const [root, name] = ref.split(".")
    if (root === "record" && name !== undefined && !known.includes(name)) return `no field "${name}" in ${defs.map((d) => d.name).join(", ")}${didYouMean(name, known)}`
  }
}

/** The inputs `where` reads, as the `when` of a record input may. */
export const inputsRead = (where: string): string[] => references(where).flatMap((ref) => (ref.startsWith("inputs.") ? [ref.split(".")[1]!] : []))

/** Why `where` cannot be used outside a flow, where only `record` exists, and `inputs.<name>` when `inputs` names them. */
export function whereProblem(where: string, defs: KindDef[], inputs?: string[]): string | undefined {
  try {
    for (const ref of references(where)) {
      const [root, name] = ref.split(".")
      if (root === "record") continue
      if (root !== "inputs" || !inputs) return `unknown name "${root}": write record.${root}`
      if (name === undefined || !inputs.includes(name)) return name === undefined ? "write inputs.<name>" : `unknown input "${name}"${didYouMean(name, inputs)}`
    }
    return unknownFields(where, defs)
  } catch (error) {
    return (error as Error).message
  }
}

/** An input that `where` reads and that is not chosen yet can not rule a record out. */
export const stillOpen = (where: string, inputs: Record<string, Json>): boolean =>
  inputsRead(where).some((name) => inputs[name] === undefined || inputs[name] === "")

/** Whether the `when` of a record field offers this record: one answer for the lists and for the check. */
export function offered(when: string | undefined, record: StoredRecord, inputs: Record<string, Json>): boolean {
  if (when === undefined) return true
  try {
    return stillOpen(when, inputs) || truthy(evaluate(when, { inputs, record: recordView(record) }))
  } catch {
    return false
  }
}

export const SORT_KEYS = ["id", "title", "status", "created_at", "updated_at"]

export const sortProblem = (sort: string, defs: KindDef[]): string | undefined => {
  const key = sort.replace(/^-/, "")
  const known = [...SORT_KEYS, ...defs.flatMap((def) => Object.keys(def.fields))]
  if (!known.includes(key)) return `cannot sort by "${key}"${didYouMean(key, known)}`
}

function compare(a: Json | undefined, b: Json | undefined): number {
  if (typeof a === "number" && typeof b === "number") return a - b
  const [x, y] = [a, b].map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
  return x! < y! ? -1 : x! > y! ? 1 : 0
}

/** `sort` is a name, `-name` for the other way round. Records without the value come last either way. */
export function sortRecords(records: StoredRecord[], sort: string, defs: KindDef[]): StoredRecord[] {
  const down = sort.startsWith("-") ? -1 : 1
  const key = sort.replace(/^-/, "")
  const value = (r: StoredRecord): Json | undefined => {
    if (key === "id") return idNumber(r.id)
    // Statuses are sorted in the order the kind lists them.
    if (key === "status") return defs.find((d) => d.name === r.kind)?.statuses.findIndex((s) => s.id === r.status)
    if (key === "title" || key === "created_at" || key === "updated_at") return r[key]
    return r.fields[key] ?? undefined
  }
  return records.map((r) => [r, value(r)] as const).sort(([a, x], [b, y]) => {
    if (x === undefined || y === undefined) return x === y ? idNumber(a.id) - idNumber(b.id) : x === undefined ? 1 : -1
    return down * compare(x, y) || idNumber(a.id) - idNumber(b.id)
  }).map(([r]) => r)
}

export type Query = { where?: string; sort?: string; limit?: number; scope?: Record<string, Json> }

export function select(records: StoredRecord[], query: Query, defs: KindDef[]): StoredRecord[] {
  let out = records
  if (query.where !== undefined) {
    try {
      out = out.filter((r) => truthy(evaluate(query.where!, { ...query.scope, record: recordView(r) })))
    } catch (error) {
      throw new RecordError("bad_where", `where: ${(error as Error).message}`)
    }
  }
  if (query.sort !== undefined) out = sortRecords(out, query.sort, defs)
  return query.limit === undefined ? out : out.slice(0, query.limit)
}

/** Every word, anywhere in the text, in any case. */
export function matcher(words: string): (...texts: string[]) => boolean {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  return (...texts) => {
    const all = texts.join("\n").toLowerCase()
    return wanted.every((word) => all.includes(word))
  }
}

export const searchRecords = (records: StoredRecord[], words: string): StoredRecord[] => {
  const match = matcher(words)
  return records.filter((r) => match(r.id, r.title, r.status, r.body, ...Object.values(r.fields).map((v) => (typeof v === "string" ? v : JSON.stringify(v)))))
}
