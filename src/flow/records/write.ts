// Changing records. The caller holds .flows/.lock, so ids are not taken twice and no update is lost.
import { randomBytes } from "node:crypto"
import { linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { didYouMean } from "../def/check.ts"
import { equal } from "../def/expr-eval.ts"
import { add as sumOf } from "../def/functions/add.ts"
import type { Json, KindDef, LoadedKind } from "../types.ts"
import { checkValue, isBlank, isEmpty, linksOf, RECORD_ID } from "./fields.ts"
import { forgottenIds } from "./forgotten.ts"
import { changedFile, newFile, readBody, storedBody, type Source } from "./format.ts"
import { addProblem, limitProblem } from "./limits/limits.ts"
import { shareProblem, type Holding } from "./limits/share.ts"
import { backlinks, linkProblem } from "./links.ts"
import { followed, mergedLines } from "./merge/merged.ts"
import { select } from "./query.ts"
import { appendLog, changesBetween, logPath, MAX_NOTE, readLog, type LogEntry } from "./log.ts"
import { fileNames, fit, getRecord, idNumber, kindDir, listRecords, MAX_RECORD_BYTES, pickKind, readRecordFile, recordPath, RecordError, relativeFile, type StoredRecord } from "./store.ts"

export type Writer = { root: string; kinds: LoadedKind[]; by: string; now: Date; /** Kept in the history entries it writes. */ gesture?: string; /** Set by a merge: what is taken already stays, also past a `share_of`. */ over?: boolean }
export type Values = { title?: Json; status?: Json; fields?: Record<string, Json>; body?: string }

const bad = (message: string) => new RecordError("invalid_fields", message)

/** `title` and `status` may be given beside `fields` or among them. */
function separate(values: Values): { title?: Json; status?: Json; fields: Record<string, Json> } {
  const { title = values.title, status = values.status, ...fields } = values.fields ?? {}
  return { title, status, fields }
}

function checkStatus(def: KindDef, status: Json): string {
  const ids = def.statuses.map((s) => s.id)
  if (typeof status === "string" && ids.includes(status)) return status
  throw bad(`status ${JSON.stringify(status)} is not a status of ${def.name}: use ${ids.join(", ")}`)
}

function checkTitle(title: Json | undefined): string {
  const line = typeof title === "string" || typeof title === "number" ? String(title).replace(/[\r\n]+/g, " ").trim() : ""
  if (!line) throw bad("a record needs a title: give title=...")
  if (line.length > 500) throw bad("title is longer than 500 characters; put the rest in the body")
  return line
}

function checkFieldValues(writer: Writer, def: KindDef, fields: Record<string, Json>) {
  const names = Object.keys(def.fields)
  for (const [name, value] of Object.entries(fields)) {
    if (!Object.hasOwn(def.fields, name)) throw bad(`kind "${def.name}" has no field "${name}"${didYouMean(name, [...names, "title", "status"])}: it has ${names.join(", ") || "none"}. The title of a record is \`title\``)
    const spec = def.fields[name]!
    if (isEmpty(value)) {
      if (spec.required) throw bad(`field "${name}" is required and cannot be empty`)
      continue
    }
    const wrong = checkValue(spec, value)
    if (wrong) throw bad(`field "${name}" ${wrong}`)
    const outside = limitProblem(spec, value)
    if (outside) throw new RecordError("out_of_range", `field "${name}" ${outside}`, name)
    for (const id of linksOf(spec, value)) {
      const problem = spec.type === "link" ? linkProblem(writer.root, writer.kinds, spec.kind, id) : undefined
      if (problem) throw new RecordError("missing_link", `field "${name}": ${problem}`)
    }
  }
}

function checkShares(writer: Writer, def: KindDef, before: Holding | undefined, after: Holding) {
  const wrong = writer.over ? undefined : shareProblem(writer.root, writer.kinds, def, before, after)
  if (wrong) throw new RecordError(wrong.code, wrong.message, wrong.field)
}

/** The id itself, or the one it was merged into. */
function current(root: string, kind: string, id: string): string {
  return followed(root, id, (one) => !!readRecordFile(recordPath(root, kind, one)))
}

/**
 * `''` empties a field that is no text. A link given with an id that was merged away is written as the record it went
 * into.
 */
function asGiven(writer: Writer, def: KindDef, values: Values): Values {
  const turn = (fields: Record<string, Json>) => Object.fromEntries(Object.entries(fields).map(([name, value]) => {
    const spec = Object.hasOwn(def.fields, name) ? def.fields[name]! : undefined
    if (isBlank(spec, value)) return [name, null]
    if (spec?.type !== "link" || !writer.kinds.some((k) => k.name === spec.kind && k.def)) return [name, value]
    const one = (id: Json) => (typeof id === "string" && RECORD_ID.test(id) ? current(writer.root, spec.kind, id) : id)
    return [name, Array.isArray(value) ? [...new Set(value.map(one))] : one(value)]
  }))
  return values.fields ? { ...values, fields: turn(values.fields) } : values
}

/** Written beside the target first, so a reader never sees half a file. */
export function publishFile(path: string, text: string, replace: boolean): boolean {
  if (Buffer.byteLength(text) > MAX_RECORD_BYTES) throw bad("the record would be larger than 1 MB")
  mkdirSync(dirname(path), { recursive: true })
  const temp = join(dirname(path), `.${randomBytes(6).toString("hex")}.tmp`)
  writeFileSync(temp, text, { flag: "wx" })
  try {
    if (replace) renameSync(temp, path)
    else linkSync(temp, path)
    return true
  } catch (error) {
    if (!replace && (error as NodeJS.ErrnoException).code === "EEXIST") return false
    throw error
  } finally {
    rmSync(temp, { force: true })
  }
}

/** After the record, so a crash loses an entry and never a change. A log that cannot be written does not undo it. */
function logChange(writer: Writer, kind: string, id: string, entry: Pick<LogEntry, "type" | "changes" | "source">) {
  try { appendLog(writer.root, kind, id, { at: writer.now.toISOString(), by: writer.by, ...entry, ...(writer.gesture ? { gesture: writer.gesture } : {}) }) } catch { /* reading the log says what is wrong with it */ }
}

/** What an earlier visit of this node, item and run made: the latest one from `since` on. */
function madeBefore<T extends { source?: Source }>(records: T[], at: Source, since: number): T | undefined {
  const same = records.filter(({ source: s }) => s && (at.via ? s.via === at.via : s.run === at.run) && s.node === at.node && s.index === at.index && s.visit >= since && s.visit <= at.visit)
  return same.sort((a, b) => b.source!.visit - a.source!.visit)[0]
}

/** What an earlier visit made and a person then merged away: the record it went into, with the source of the one that went. */
function mergedAway(writer: Writer, def: KindDef, at: Source, since: number): StoredRecord | undefined {
  const made = madeBefore(mergedLines(writer.root).filter((line) => line.from.startsWith(`${def.prefix}-`)), at, since)
  const into = made && getRecord(writer.root, def, made.from)?.record
  return into && { ...into, source: made.source }
}

/** What an earlier visit joined through `where`, which may not fit it any more: only its history says so. */
function joinedBefore(writer: Writer, kind: string, records: StoredRecord[], at: Source, since: number): StoredRecord | undefined {
  const joins = records.flatMap((record) => readLog(writer.root, kind, record.id).entries.flatMap(({ type, source }) => (type === "joined" ? [{ record, source }] : [])))
  return madeBefore(joins, at, since)?.record
}

/** A record made again takes the new values. A title that came from `title_field` follows it. */
function retake(writer: Writer, def: KindDef, made: StoredRecord, values: Values): StoredRecord {
  const given = separate(values)
  const from = def.title_field === "title" ? undefined : given.fields[def.title_field]
  const follows = isEmpty(given.title) && !isEmpty(from) && made.title === String(made.fields[def.title_field] ?? "")
  return updateRecord(writer, def.name, made.id, follows ? { ...values, title: from } : values)
}

function read(root: string, def: KindDef, id: string): StoredRecord {
  const found = getRecord(root, def, id)
  if (!found) throw new RecordError("unknown_record", `no record ${id}`)
  return found.record
}

/**
 * With `source`, no second record is made for the same node and item of a run: an earlier try of the same visit returns
 * what it made, and an earlier visit from `since` on (a retried run) has its record updated.
 */
export function createRecord(writer: Writer, kind: string, values: Values, source?: Source, since = source?.visit ?? 1): StoredRecord {
  const def = pickKind(writer.kinds, kind)
  values = asGiven(writer, def, values)
  if (source) {
    const made = madeBefore(listRecords(writer.root, kind, writer.kinds).records, source, since) ?? mergedAway(writer, def, source, since)
    if (made) return made.source!.visit === source.visit && made.source!.run === source.run ? made : retake(writer, def, made, values)
  }
  const given = separate(values)
  // `title=` works for every kind, also where the title is kept in a field such as a name.
  if (def.title_field !== "title" && !isEmpty(given.title) && isEmpty(given.fields[def.title_field])) given.fields = { ...given.fields, [def.title_field]: given.title! }
  // Said before what is missing: a misspelt name is often why something is.
  const unknown = Object.keys(given.fields).filter((name) => !Object.hasOwn(def.fields, name))
  if (unknown.length) checkFieldValues(writer, def, Object.fromEntries(unknown.map((name) => [name, given.fields[name]!])))
  const fields: Record<string, Json> = {}
  for (const [name, spec] of Object.entries(def.fields)) {
    const value = given.fields[name] ?? (spec.type === "link" ? undefined : spec.default)
    if (!isEmpty(value)) fields[name] = value!
    else if (spec.required) throw bad(`field "${name}" is required: give ${name}=<${spec.type}>`)
  }
  checkFieldValues(writer, def, { ...given.fields, ...fields })
  const title = checkTitle(isEmpty(given.title) && def.title_field !== "title" ? fields[def.title_field] : given.title)
  const status = isEmpty(given.status) ? def.statuses[0]!.id : checkStatus(def, given.status!)
  checkShares(writer, def, undefined, { id: "", status, fields })
  const text = newFile({ title, status, now: writer.now.toISOString(), by: writer.by, source, fields, body: values.body ?? "" })
  kindDir(writer.root, kind)
  // A history left without its record keeps its id, so that no record takes over another's past.
  const taken = fileNames(writer.root, kind, true).filter((name) => name.startsWith(`${def.prefix}-`)).map((name) => idNumber(name.split(".")[0]!))
  // A forgotten id is not given again: old runs and links would point at someone else.
  const gone = [...forgottenIds(writer.root).map((f) => f.id), ...mergedLines(writer.root).map((m) => m.from)].filter((id) => id.startsWith(`${def.prefix}-`)).map(idNumber)
  let number = Math.max(0, ...taken.filter(Number.isSafeInteger), ...gone)
  for (;;) {
    const id = `${def.prefix}-${++number}`
    if (!publishFile(recordPath(writer.root, kind, id), text, false)) continue
    logChange(writer, kind, id, { type: "created" })
    return read(writer.root, def, id)
  }
}

const comparable = (value: Json) => (typeof value === "string" ? value.trim().toLowerCase() : value)

/**
 * `create` with `key`: the oldest record with the same value of that field is updated, else one is made. Text is compared
 * without case or surrounding space, and the key field itself is left as the record has it. `others` have it too. With
 * `only`, a record has to fit its `where` to be taken, and which one was is noted in its history.
 */
export function upsertRecord(writer: Writer, kind: string, key: string, values: Values, source: Source, since = source.visit, only?: { where: string; scope: Record<string, Json> }): { record: StoredRecord; created: boolean; others: string[] } {
  const def = pickKind(writer.kinds, kind)
  const value = values.fields?.[key] ?? null
  if (isEmpty(value) || comparable(value) === "") throw bad(`key "${key}" is empty here, so no record can be found by it: give it a value, or leave \`key\` out`)
  const records = listRecords(writer.root, kind, writer.kinds).records
  const made = madeBefore(records, source, since) ?? mergedAway(writer, def, source, since)
  if (made) return { record: createRecord(writer, kind, values, source, since), created: true, others: [] }
  const joined = only && joinedBefore(writer, kind, records, source, since)
  const same = joined ? [joined] : records.filter((r) => equal(comparable((key === "title" ? r.title : r.fields[key]) ?? null), comparable(value)))
  const [first, ...rest] = joined || !only ? same : select(same, only, [def])
  if (!first) return { record: createRecord(writer, kind, values, source, since), created: true, others: [] }
  if (first.broken) throw new RecordError("invalid_record", `${relativeFile(def.name, first.id)} has this ${key} and does not fit its kind: repair it first (openflow records check)`)
  const { [key]: _, ...fields } = values.fields!
  // Before the write: what it changes may be what makes the record no longer fit.
  if (only && !joined) logChange(writer, kind, first.id, { type: "joined", source })
  return { record: updateRecord(writer, kind, first.id, { ...values, fields }), created: false, others: rest.map((r) => r.id) }
}

/** What the person who is refused needs to see: the value on disk of each thing they tried to change. */
function conflict(record: StoredRecord, values: Values): RecordError {
  const given = separate(values)
  const names = [...new Set(["status", ...(given.title === undefined ? [] : ["title"]), ...Object.keys(given.fields), ...(values.body === undefined ? [] : ["body"])])]
  const now = names.map((name) => {
    const value = name === "status" || name === "title" || name === "body" ? record[name] : record.fields[name] ?? null
    return `${name} ${JSON.stringify(value)?.slice(0, 120)}`
  })
  return new RecordError("conflict", `${record.id} changed since you saw it (last written ${record.updated_at} by ${record.updated_by}). It now has ${now.join(", ")}. Nothing was written: look at it again, then repeat your change.`)
}

function checkBase(root: string, def: KindDef, id: string, base: string | undefined, values: Values) {
  if (base === undefined) return
  const read = readRecordFile(recordPath(root, def.name, id))
  if (!read) throw new RecordError("conflict", `${id} was deleted since you saw it. Nothing was written.`)
  // A short hash, as `openflow record` prints it, is enough.
  if (base.length >= 8 && read.hash.startsWith(base)) return
  throw "parts" in read ? conflict(fit(def, id, read.parts, read.hash).record, values) : new RecordError("conflict", `${relativeFile(def.name, id)} changed since you saw it and cannot be read now. Nothing was written.`)
}

/** Merges `values` into the record. A field set to null is removed. Nothing is written when nothing differs. */
export function updateRecord(writer: Writer, kind: string, id: string, values: Values, base?: string, source?: Source): StoredRecord {
  const def = pickKind(writer.kinds, kind)
  if (id.startsWith(`${def.prefix}-`)) id = current(writer.root, kind, id)
  values = asGiven(writer, def, values)
  checkBase(writer.root, def, id, base, values)
  const record = read(writer.root, def, id)
  const given = separate(values)
  const title = isEmpty(given.title) ? undefined : checkTitle(given.title)
  const status = isEmpty(given.status) ? undefined : checkStatus(def, given.status!)
  const fields = Object.fromEntries(Object.entries(given.fields).filter(([name, value]) => !equal(value, record.fields[name] ?? null)))
  // Only what changes is checked: a field that was already wrong stays listed as a problem and is not repaired here.
  checkFieldValues(writer, def, fields)
  const body = values.body === undefined || readBody(storedBody(values.body)) === record.body ? undefined : values.body
  const change = { title: title === record.title ? undefined : title, status: status === record.status ? undefined : status, fields, body }
  if (change.title === undefined && change.status === undefined && body === undefined && !Object.keys(fields).length) return record
  const next = Object.fromEntries(Object.entries({ ...record.fields, ...fields }).filter(([, value]) => !isEmpty(value)))
  checkShares(writer, def, record, { id, status: change.status ?? record.status, fields: next })
  const path = recordPath(writer.root, kind, id)
  const onDisk = readRecordFile(path) as { parts: Parameters<typeof changedFile>[0] }
  publishFile(path, changedFile(onDisk.parts, { ...change, now: writer.now.toISOString(), by: writer.by }, def), true)
  const after = read(writer.root, def, id)
  const changes = changesBetween(record, after)
  if (Object.keys(changes).length) logChange(writer, kind, id, { type: "changed", changes, ...(source ? { source } : {}) })
  return after
}

/**
 * A note leaves the record as it is, so it needs no `base`. With `source`, one node and item of a run writes it once:
 * not again for the same visit, nor with the same text for a visit from `since` on (a retried run).
 */
export function addNote(writer: Writer, kind: string, id: string, text: Json | undefined, source?: Source, since = source?.visit ?? 1): StoredRecord {
  const record = read(writer.root, pickKind(writer.kinds, kind), id)
  id = record.id
  const note = typeof text === "string" ? text.replace(/^\s*\n/, "").trimEnd() : ""
  if (!note.trim()) throw bad("a note needs text")
  if (note.length > MAX_NOTE) throw bad(`a note is at most ${MAX_NOTE} characters, this one has ${note.length}`)
  const written = source && readLog(writer.root, kind, id).entries.some(({ type, source: s, text: t }) =>
    type === "note" && s && (source.via ? s.via === source.via : s.run === source.run) && s.node === source.node && s.index === source.index && ((s.visit === source.visit && s.run === source.run) || (s.visit >= since && s.visit <= source.visit && t === note)))
  if (!written) appendLog(writer.root, kind, id, { at: writer.now.toISOString(), by: writer.by, type: "note", text: note, ...(source ? { source } : {}), ...(writer.gesture ? { gesture: writer.gesture } : {}) })
  return record
}

// `add:` of a record update: amounts put on number fields in one step under the record lock, once for one run, node and item.
/** Kept by the node before it writes, for a crash between the record and its history. */
export type AddMark = { id: string; before: string }
export type AddOnce = { source: Source; since: number; mark?: AddMark; note: (mark: AddMark) => void }

function written(writer: Writer, kind: string, id: string, { source, since }: AddOnce): boolean {
  return readLog(writer.root, kind, id).entries.some(({ type, source: s }) =>
    type === "changed" && s && (source.via ? s.via === source.via : s.run === source.run) && s.node === source.node && s.index === source.index && s.visit >= since && s.visit <= source.visit)
}

export function addToRecord(writer: Writer, kind: string, id: string, add: Record<string, Json>, values: Values, once: AddOnce): StoredRecord {
  const def = pickKind(writer.kinds, kind)
  if (id.startsWith(`${def.prefix}-`)) id = current(writer.root, kind, id)
  const file = readRecordFile(recordPath(writer.root, def.name, id))
  // With no file, `updateRecord` says so.
  if (!file) return updateRecord(writer, kind, id, values)
  const record = updateRecord(writer, kind, id, {})
  // Where the record no longer is as it was before the write, it is taken as done: never twice.
  if (written(writer, kind, id, once) || (once.mark?.id === id && once.mark.before !== file.hash)) return record
  const fields: Record<string, Json> = { ...values.fields }
  for (const [name, amount] of Object.entries(add)) {
    if (amount === null || amount === "") continue
    const old = record.fields[name] ?? 0
    if (typeof amount !== "number" || !Number.isFinite(amount)) throw new RecordError("invalid_fields", `\`add.${name}\` needs a number, not ${JSON.stringify(amount)?.slice(0, 60)}`)
    if (typeof old !== "number") throw new RecordError("invalid_fields", `${id} has ${JSON.stringify(old)?.slice(0, 60)} in "${name}", which is not a number: put it right first`)
    fields[name] = sumOf([old, amount])
    const outside = addProblem(id, name, def.fields[name] ?? {}, old, amount, fields[name] as number)
    if (outside) throw new RecordError("out_of_range", outside, name)
  }
  once.note({ id, before: file.hash })
  return updateRecord(writer, kind, id, { ...values, fields }, undefined, once.source)
}

/** False when there was nothing to delete. A record that others link to stays, so that no link is left dangling. */
export function deleteRecord(writer: Writer, kind: string, id: string, base?: string): boolean {
  const def = pickKind(writer.kinds, kind)
  if (!id.startsWith(`${def.prefix}-`)) throw new RecordError("unknown_record", `${JSON.stringify(id.slice(0, 80))} is not an id of kind "${kind}"`)
  const path = recordPath(writer.root, kind, id)
  if (!readRecordFile(path)) {
    const into = current(writer.root, kind, id)
    // Never followed: deleting the old id must not take the record it went into.
    if (into !== id) throw new RecordError("merged", `${id} was merged into ${into}: delete ${into} if you mean that record`)
    return false
  }
  checkBase(writer.root, def, id, base, {})
  const from = backlinks(writer.root, writer.kinds, kind, id).filter((link) => link.id !== id)
  if (from.length) throw new RecordError("linked", `${id} is linked from ${from.slice(0, 5).map((l) => `${l.id} (${l.field})`).join(", ")}${from.length > 5 ? ` and ${from.length - 5} more` : ""}: change or delete those first`)
  rmSync(path)
  rmSync(logPath(writer.root, kind, id), { force: true })
  return true
}
