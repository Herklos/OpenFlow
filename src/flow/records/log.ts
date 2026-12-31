// The history of a record: .flows/records/<kind>/<id>.log.jsonl, one JSON line per entry, only ever appended to.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, writeSync } from "node:fs"
import { settle } from "../disk/write.ts"
import { isObject, equal } from "../def/expr-eval.ts"
import type { Json } from "../types.ts"
import type { Source } from "./format.ts"
import { fileNames, LOG_SUFFIX, recordPath, RecordError, type RecordProblem, type StoredRecord } from "./store.ts"

export const MAX_LOG_BYTES = 10 * 1024 * 1024
export const MAX_NOTE = 10_000
const MAX_VALUE = 200
const MAX_WARNINGS = 20

export type Changes = Record<string, [Json, Json]>
export type HistoryEntry = { at: string; by: string; type: "created" | "changed" | "note"; changes?: Changes; text?: string; /** The record it was on, before a merge. */ from?: string }
/**
 * `source` is the node that wrote a note, so that running it again does not write it twice. `joined` is no part of the
 * history shown: a `create` with `where` took this record, and finds it again when it runs again.
 */
export type LogEntry = Omit<HistoryEntry, "type"> & { type: HistoryEntry["type"] | "joined"; source?: Source; /** The gesture that wrote it, so that it is not applied twice. */ gesture?: string }

export const logPath = (root: string, kind: string, id: string) => `${recordPath(root, kind, id).slice(0, -".md".length)}${LOG_SUFFIX}`

const logFile = (kind: string, id: string) => `.flows/records/${kind}/${id}${LOG_SUFFIX}`

/** Why a log is left alone, or nothing. It may not exist yet. */
function unusable(path: string, adding = 0): string | undefined {
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(path) } catch { return }
  if (!stat.isFile()) return "is a link or not a regular file"
  if (stat.size + adding > MAX_LOG_BYTES) return "is full: it would be larger than 10 MB"
}

export function appendLog(root: string, kind: string, id: string, entry: LogEntry): void {
  const path = logPath(root, kind, id)
  const line = `${JSON.stringify(entry)}\n`
  const wrong = unusable(path, Buffer.byteLength(line))
  if (wrong) throw new RecordError("unsafe_path", `${logFile(kind, id)} ${wrong}, so nothing was added to it`)
  const fd = openSync(path, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o666)
  try {
    const { size } = fstatSync(fd)
    const last = Buffer.alloc(1)
    // A line torn by a crash is closed first, or this one would be lost with it.
    const torn = size > 0 && readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10
    const data = Buffer.from(torn ? `\n${line}` : line)
    if (writeSync(fd, data) !== data.length) throw new Error(`${logFile(kind, id)} was not written whole`)
    settle(fd)
  } finally {
    closeSync(fd)
  }
}

function entryOf(line: string): LogEntry | undefined {
  let value: unknown
  try { value = JSON.parse(line) } catch { return }
  if (!isObject(value) || typeof value.at !== "string" || typeof value.by !== "string") return
  if (value.type !== "created" && value.type !== "changed" && value.type !== "note" && value.type !== "joined") return
  if (value.text !== undefined && typeof value.text !== "string") return
  if (value.changes !== undefined && !(isObject(value.changes) && Object.values(value.changes).every((pair) => Array.isArray(pair) && pair.length === 2))) return
  return value as unknown as LogEntry
}

/** The entries in the order they were written. A line that cannot be read is skipped with a warning. */
export function readLog(root: string, kind: string, id: string): { entries: LogEntry[]; problems: RecordProblem[] } {
  const path = logPath(root, kind, id)
  const entries: LogEntry[] = []
  const problems: RecordProblem[] = []
  const warn = (message: string, line?: number) => problems.push({ file: logFile(kind, id), kind, id, path: "", message, severity: "warning", ...(line === undefined ? {} : { line, column: 1 }) })
  const wrong = unusable(path)
  if (wrong) {
    warn(`${wrong}, so the history is not read`)
    return { entries, problems }
  }
  let text: string
  try { text = readFileSync(path, "utf8") } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") warn("cannot be read, so the history is not shown")
    return { entries, problems }
  }
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.trim()) continue
    const entry = entryOf(line)
    if (entry) entries.push(entry)
    else if (problems.length < MAX_WARNINGS) warn("is not an entry of a history, so it is skipped", i + 1)
  }
  return { entries, problems }
}

function cut(value: Json): Json {
  if (typeof value === "string") return value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}…` : value
  if (value === null || JSON.stringify(value).length <= MAX_VALUE) return value
  if (!Array.isArray(value)) return `${JSON.stringify(value).slice(0, MAX_VALUE)}…`
  // A list keeps whole items, so that the ids of a link field stay ids.
  let kept = 0
  while (JSON.stringify(value.slice(0, kept + 1)).length <= MAX_VALUE) kept++
  return [...value.slice(0, kept), "…"]
}

/** What differs between two versions of a record. The body is only named. */
export function changesBetween(before: StoredRecord, after: StoredRecord): Changes {
  const out: Changes = {}
  for (const name of ["title", "status"] as const) if (before[name] !== after[name]) out[name] = [cut(before[name]), cut(after[name])]
  for (const name of new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])) {
    const [was, is] = [before.fields[name] ?? null, after.fields[name] ?? null]
    if (!equal(was, is)) out[name] = [cut(was), cut(is)]
  }
  if (before.body !== after.body) out.body = [null, null]
  return out
}

/**
 * Newest first. When the log does not say when the record was created or last changed (it is older than the log, or was
 * edited by hand), the front matter does.
 */
export function historyOf(record: StoredRecord, entries: LogEntry[]): HistoryEntry[] {
  const all = entries.flatMap(({ source, gesture, type, ...entry }): HistoryEntry[] => (type === "joined" ? [] : [{ ...entry, type }]))
  if (record.created_at && !all.some((e) => e.type === "created")) {
    all.unshift({ at: record.created_at, by: record.updated_at === record.created_at ? record.updated_by : "", type: "created" })
  }
  const known = all.reduce((last, e) => (e.type !== "note" && e.at > last ? e.at : last), "")
  if (record.updated_at > known) all.push({ at: record.updated_at, by: record.updated_by, type: "changed" })
  return all.reverse().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

/** The record of a kind whose history holds this gesture. */
export function writtenBy(root: string, kind: string, gesture: string): string | undefined {
  for (const name of fileNames(root, kind, true)) {
    if (!name.endsWith(LOG_SUFFIX)) continue
    const id = name.slice(0, -LOG_SUFFIX.length)
    if (readLog(root, kind, id).entries.some((entry) => entry.gesture === gesture)) return id
  }
}
