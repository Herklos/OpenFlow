// The `kind` gesture: a kind's file is written, and records follow a status or field that was renamed. The caller
// holds .flows/.lock.
import { createHash, randomBytes } from "node:crypto"
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Applied } from "../run/gestures.ts"
import type { Gesture, KindDef, LoadedKind } from "../types.ts"
import { isNothing } from "./fields.ts"
import { movedFile } from "./format.ts"
import { draftKinds, KIND_NAME, loadKinds } from "./kinds.ts"
import { appendLog, changesBetween } from "./log.ts"
import { fit, listRecords, readRecordFile, recordPath, RecordError, type StoredRecord } from "./store.ts"
import { publishFile } from "./write.ts"

export type KindGesture = Extract<Gesture, { type: "kind" }>
export type Moves = { statuses?: Record<string, string>; fields?: Record<string, string> }

const digest = (text: string) => createHash("sha256").update(text).digest("hex")

/** The file of a kind, refused when a link would lead out of the project. It may not exist yet. */
function kindPath(root: string, name: string): string {
  if (!KIND_NAME.test(name)) throw new RecordError("invalid_kind", `not a kind name: ${JSON.stringify(name.slice(0, 80))}`)
  let dir = realpathSync(root)
  for (const part of [".flows", "kinds"]) {
    dir = join(dir, part)
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(dir) } catch { mkdirSync(dir); continue }
    if (!stat.isDirectory()) throw new RecordError("unsafe_path", `${dir} is a link or a file, not a folder: kinds are only written inside the project`)
  }
  return join(dir, `${name}.yaml`)
}

export function kindSource(root: string, name: string): string | undefined {
  const path = kindPath(root, name)
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(path) } catch { return }
  if (!stat.isFile()) throw new RecordError("unsafe_path", `.flows/kinds/${name}.yaml is a link or not a regular file`)
  return readFileSync(path, "utf8")
}

/** How many records hold each status and each field, also the ones the kind does not name. */
export function kindUse(root: string, kinds: LoadedKind[], name: string): { total: number; statuses: Record<string, number>; fields: Record<string, number> } {
  const out = { total: 0, statuses: {} as Record<string, number>, fields: {} as Record<string, number> }
  if (!kinds.some((k) => k.name === name && k.def)) return out
  const add = (counts: Record<string, number>, key: string) => { counts[key] = (Object.hasOwn(counts, key) ? counts[key]! : 0) + 1 }
  for (const record of listRecords(root, name, kinds).records) {
    out.total++
    if (record.status) add(out.statuses, record.status)
    for (const [field, value] of Object.entries(record.fields)) if (!isNothing(value)) add(out.fields, field)
  }
  return out
}

function checkMoves(before: KindDef | undefined, after: KindDef, moves: Moves) {
  for (const [from, to] of Object.entries(moves.statuses ?? {})) {
    if (!after.statuses.some((s) => s.id === to)) throw new RecordError("invalid_fields", `records with the status "${from}" cannot take "${to}": the kind has no such status`)
  }
  for (const [from, to] of Object.entries(moves.fields ?? {})) {
    if (!Object.hasOwn(after.fields, to)) throw new RecordError("invalid_fields", `the field "${from}" cannot become "${to}": the kind has no such field`)
    // Two fields made into one would lose the value of either.
    if (before && Object.hasOwn(before.fields, to) && !Object.hasOwn(moves.fields!, to)) throw new RecordError("invalid_fields", `the field "${from}" cannot become "${to}": records have a "${to}" already`)
  }
}

const pick = (moves: Record<string, string> | undefined, key: string) => (moves && Object.hasOwn(moves, key) && moves[key] !== key ? moves[key] : undefined)

function moveRecord(root: string, def: KindDef, record: StoredRecord, moves: Moves, now: string, by: string): boolean {
  const status = pick(moves.statuses, record.status)
  const fields = Object.fromEntries(Object.keys(record.fields).flatMap((name) => { const to = pick(moves.fields, name); return to ? [[name, to]] : [] }))
  if (status === undefined && !Object.keys(fields).length) return false
  const path = recordPath(root, def.name, record.id)
  const read = readRecordFile(path)
  if (!read || !("parts" in read)) return false
  publishFile(path, movedFile(read.parts, { status, fields, now, by }), true)
  const after = readRecordFile(path)
  if (after && "parts" in after) {
    try { appendLog(root, def.name, record.id, { at: now, by, type: "changed", changes: changesBetween(record, fit(def, record.id, after.parts, after.hash).record) }) } catch { /* reading the log says what is wrong with it */ }
  }
  return true
}

/** The kind first: were it stopped halfway, the records left show up as having a status or field that is not listed. */
export function applyKind(root: string, gesture: KindGesture, now: Date, by = "owner"): Applied {
  try {
    const { kind: name, source, base, moves = {} } = gesture
    const path = kindPath(root, name)
    const before = kindSource(root, name)
    if ((before === undefined ? undefined : digest(before)) !== base) {
      throw new RecordError("conflict", before === undefined ? "The file was removed since you opened it." : base === undefined ? `There is a kind "${name}" already.` : "The file changed since you opened it.")
    }
    const kinds = loadKinds(root)
    const old = kinds.find((k) => k.name === name)?.def
    const made = draftKinds(root, { name, source }).find((k) => k.name === name)!
    if (!made.def) throw new RecordError("invalid_kind", made.problems.filter((p) => p.severity === "error").map((p) => `${p.path ? `${p.path}: ` : ""}${p.message}`).join("; "))
    const records = old ? listRecords(root, name, kinds).records : []
    if (old && old.prefix !== made.def.prefix && records.length) throw new RecordError("prefix_used", `${records.length} record(s) have ids that start with ${old.prefix}-, so the prefix stays`)
    checkMoves(old, made.def, moves)
    // A `share_of` elsewhere names fields of this kind: renaming one must not leave that kind unreadable.
    for (const other of draftKinds(root, { name, source })) {
      if (other.def || other.name === name || !kinds.some((k) => k.name === other.name && k.def)) continue
      throw new RecordError("invalid_kind", `kind "${other.name}" would no longer load: ${other.problems.map((p) => `${p.path}: ${p.message}`).join("; ")}`)
    }
    const temp = `${path.slice(0, -".yaml".length)}.${randomBytes(6).toString("hex")}.tmp`
    try { writeFileSync(temp, source, { flag: "wx" }); renameSync(temp, path) } finally { rmSync(temp, { force: true }) }
    let changed = 0
    for (const record of records) {
      try { if (moveRecord(root, made.def, record, moves, now.toISOString(), by)) changed++ } catch (error) {
        throw new RecordError("moved_partly", `The kind was saved and ${changed} record(s) were changed, then ${record.id} could not be: ${(error as Error).message}`)
      }
    }
    return { ok: true, data: { kind: name, hash: digest(source), changed } }
  } catch (error) {
    return { ok: false, error: error instanceof RecordError ? error.code : "kind_failed", message: (error as Error).message }
  }
}
