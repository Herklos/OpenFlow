// Reading .flows/records/. Ids and kinds are checked before they become a path, and links are not followed.
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { isObject } from "../def/expr-eval.ts"
import type { FlowRecord, Json, KindDef, LoadedKind, Problem } from "../types.ts"
import { checkValue, isEmpty, isNothing, RECORD_ID } from "./fields.ts"
import { limitProblem } from "./limits/limits.ts"
import { lineOf, readBody, split, type Broken, type Parts, type Source } from "./format.ts"
import { KIND_NAME, loadKinds } from "./kinds.ts"
import { followed } from "./merge/merged.ts"

export const MAX_RECORD_BYTES = 1024 * 1024

export class RecordError extends Error {
  readonly code: string
  readonly field?: string
  constructor(code: string, message: string, field?: string) {
    super(message)
    this.code = code
    this.field = field
  }
}

export type RecordProblem = Problem & { file: string; kind: string; id?: string }

/** `broken`: a value cannot be trusted, so a flow does not get the record. */
export type StoredRecord = FlowRecord & { source?: Source; broken?: boolean }

export type Listed = { records: StoredRecord[]; problems: RecordProblem[] }

export const problemText = (p: RecordProblem) => `${p.file}${p.line === undefined ? "" : `:${p.line}:${p.column}`}: ${p.severity}: ${p.path ? `${p.path}: ` : ""}${p.message}`

export const relativeFile = (kind: string, id: string) => `.flows/records/${kind}/${id}.md`

/** The folder of a kind, refused when a link would lead out of the project. It may not exist yet. */
export function kindDir(root: string, kind: string): string {
  if (!KIND_NAME.test(kind)) throw new RecordError("unknown_kind", `not a kind name: ${JSON.stringify(kind.slice(0, 80))}`)
  let dir = realpathSync(root)
  for (const part of [".flows", "records", kind]) {
    dir = join(dir, part)
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(dir) } catch { continue }
    if (!stat.isDirectory()) throw new RecordError("unsafe_path", `${dir} is a link or a file, not a folder: records are only written inside the project`)
  }
  return dir
}

export function recordPath(root: string, kind: string, id: string): string {
  if (!RECORD_ID.test(id)) throw new RecordError("unknown_record", `not a record id: ${JSON.stringify(id.slice(0, 80))} (an id looks like INV-1)`)
  return join(kindDir(root, kind), `${id}.md`)
}

export type FileRead = { parts: Parts; hash: string; text: string } | { broken: Broken; hash: string }

const cache = new Map<string, { stamp: string; read: FileRead }>()

/** Undefined when there is no file. Parsed once per version of the file. */
export function readRecordFile(path: string): FileRead | undefined {
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(path) } catch { return }
  if (!stat.isFile()) return { broken: { message: "is a link or not a regular file, so it is not read" }, hash: "" }
  const stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}:${stat.ino}`
  const hit = cache.get(path)
  if (hit?.stamp === stamp) return hit.read
  let read: FileRead
  if (stat.size > MAX_RECORD_BYTES) read = { broken: { message: "is larger than 1 MB" }, hash: "" }
  else {
    const text = readFileSync(path, "utf8")
    const hash = createHash("sha256").update(text).digest("hex")
    const parts = split(text)
    read = "front" in parts ? { parts, hash, text } : { broken: parts, hash }
  }
  cache.set(path, { stamp, read })
  return read
}

/** The record as far as it can be read, with everything that does not fit its kind. */
export function fit(def: KindDef, id: string, parts: Parts, hash: string): { record: StoredRecord; problems: RecordProblem[] } {
  const file = relativeFile(def.name, id)
  const problems: RecordProblem[] = []
  const report = (path: string, message: string, severity: Problem["severity"] = "error") =>
    problems.push({ file, kind: def.name, id, path, message, severity, ...lineOf(parts.yaml, path) })
  const { front } = parts
  const text = (key: string, severity: Problem["severity"]): string => {
    const value = front[key]
    if (typeof value === "string" && value) return value
    report(key, isEmpty(value) ? "is missing" : "must be text", severity)
    return isEmpty(value) ? "" : String(value)
  }
  const title = text("title", "error")
  const status = text("status", "error")
  if (status && !def.statuses.some((s) => s.id === status)) report("status", `"${status}" is not a status of ${def.name}: use ${def.statuses.map((s) => s.id).join(", ")}`)
  const created_at = text("created_at", "warning")
  const updated_at = text("updated_at", "warning")
  const updated_by = text("updated_by", "warning")
  let fields: Record<string, Json> = {}
  if (isObject(front.fields)) fields = front.fields
  else if (!isEmpty(front.fields)) report("fields", "must be a map")
  for (const [name, value] of Object.entries(fields)) {
    const spec = Object.hasOwn(def.fields, name) ? def.fields[name]! : undefined
    if (!spec && isNothing(value)) continue
    if (!spec) report(`fields.${name}`, `kind "${def.name}" has no such field`, "warning")
    else if (!isEmpty(value)) {
      const wrong = checkValue(spec, value)
      const outside = wrong ? undefined : limitProblem(spec, value)
      if (wrong) report(`fields.${name}`, wrong)
      else if (outside) report(`fields.${name}`, outside, "warning")
    }
  }
  for (const [name, spec] of Object.entries(def.fields)) {
    if (spec.required && isEmpty(fields[name])) report(`fields.${name}`, "is required and missing", "warning")
  }
  const record: StoredRecord = { id, kind: def.name, title, status, fields, body: readBody(parts.body), created_at, updated_at, updated_by, hash }
  if (isObject(front.source)) record.source = front.source as unknown as Source
  if (problems.some((p) => p.severity === "error")) record.broken = true
  return { record, problems }
}

export const LOG_SUFFIX = ".log.jsonl"

export const idNumber = (id: string) => Number(id.slice(id.lastIndexOf("-") + 1))

/** The names in a kind's folder, hidden files (a write in progress) and histories left out unless `logs` asks for them. */
export function fileNames(root: string, kind: string, logs = false): string[] {
  try {
    return readdirSync(kindDir(root, kind)).filter((name) => !name.startsWith(".") && (logs || !name.endsWith(LOG_SUFFIX)))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw error
  }
}

function listKind(root: string, def: KindDef, out: Listed) {
  const records: StoredRecord[] = []
  const names = fileNames(root, def.name)
  const dir = names.length ? kindDir(root, def.name) : ""
  for (const name of names) {
    const id = name.slice(0, -".md".length)
    const file = `.flows/records/${def.name}/${name}`
    const problem = (message: string, at?: Broken) => out.problems.push({ file, kind: def.name, path: "", message, severity: "error", line: at?.line, column: at?.column })
    if (!name.endsWith(".md") || !RECORD_ID.test(id) || !id.startsWith(`${def.prefix}-`)) {
      problem(`not a record file of this kind: its name is ${def.prefix}-<number>.md`)
      continue
    }
    const read = readRecordFile(join(dir, name))
    if (!read) continue
    if ("broken" in read) {
      problem(read.broken.message, read.broken)
      continue
    }
    const fitted = fit(def, id, read.parts, read.hash)
    records.push(fitted.record)
    out.problems.push(...fitted.problems)
  }
  out.records.push(...records.sort((a, b) => idNumber(a.id) - idNumber(b.id)))
}

/** Folders of records whose kind is gone or does not load. */
function orphans(root: string, kinds: LoadedKind[]): RecordProblem[] {
  let folders: string[]
  try {
    folders = readdirSync(join(root, ".flows", "records"), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && !kinds.some((k) => k.name === e.name && k.def)).map((e) => e.name)
  } catch {
    return []
  }
  return folders.sort().map((name) => ({
    file: `.flows/records/${name}`, kind: name, path: "", severity: "error" as const,
    message: kinds.some((k) => k.name === name) ? `kind "${name}" is invalid (openflow validate), so its records are not read` : `there is no kind "${name}" (.flows/kinds/${name}.yaml), so its records are not read`,
  }))
}

export function pickKind(kinds: LoadedKind[], name: string): KindDef {
  const found = kinds.find((k) => k.name === name)
  if (found?.def) return found.def
  if (found) throw new RecordError("invalid_kind", `kind "${name}" is invalid: openflow validate`)
  const names = kinds.map((k) => k.name)
  throw new RecordError("unknown_kind", `no kind "${name}": ${names.length ? `the kinds are ${names.join(", ")}` : "there are none, add .flows/kinds/<kind>.yaml"}`)
}

/** The kind an id belongs to, by its prefix. */
export function kindOfId(kinds: LoadedKind[], id: string): KindDef {
  const prefix = id.slice(0, id.lastIndexOf("-"))
  const def = RECORD_ID.test(id) ? kinds.find((k) => k.def?.prefix === prefix)?.def : undefined
  if (def) return def
  const prefixes = kinds.flatMap((k) => (k.def ? [`${k.def.prefix} (${k.name})`] : []))
  throw new RecordError("unknown_record", `no record ${JSON.stringify(id.slice(0, 80))}: an id is <prefix>-<number>, with ${prefixes.join(", ") || "no kind defined yet"}`)
}

/** All records, or those of one kind, by kind and number. */
export function listRecords(root: string, kind?: string, kinds = loadKinds(root)): Listed {
  const out: Listed = { records: [], problems: [] }
  if (kind !== undefined) listKind(root, pickKind(kinds, kind), out)
  else {
    for (const loaded of kinds) if (loaded.def) listKind(root, loaded.def, out)
    out.problems.push(...orphans(root, kinds))
  }
  return out
}

/** Undefined when there is no such record. A file that cannot be read is an error. */
export function getRecord(root: string, def: KindDef, id: string): { record: StoredRecord; problems: RecordProblem[] } | undefined {
  if (!id.startsWith(`${def.prefix}-`)) throw new RecordError("unknown_record", `${JSON.stringify(id.slice(0, 80))} is not an id of kind "${def.name}": those start with ${def.prefix}-`)
  // An id that was merged away gives the record it went into.
  id = followed(root, id, (one) => !!readRecordFile(recordPath(root, def.name, one)))
  const read = readRecordFile(recordPath(root, def.name, id))
  if (!read) return
  if ("broken" in read) {
    const at = read.broken.line === undefined ? "" : `:${read.broken.line}:${read.broken.column}`
    throw new RecordError("invalid_record", `${relativeFile(def.name, id)}${at}: ${read.broken.message}`)
  }
  return fit(def, id, read.parts, read.hash)
}
