// Where in the project something about a person is written. It only reads; forget.ts acts on what is found.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from "node:fs"
import { join, relative } from "node:path"
import { readEvents, readRun, runIds } from "../run/read.ts"
import { runDir } from "../run/journal.ts"
import { TERMINAL } from "../run/fold.ts"
import { found, foundIn, type Needle } from "./match.ts"
import { readEml } from "../files/mail/eml.ts"
import type { FileHit, RunHit } from "./types.ts"

export type { FileHit, RunHit }

const FILE_MAX = 20 * 1024 * 1024
const FILES_MAX = 20_000
const SKIP = new Set([".git", "node_modules"])

/** Every regular file below a folder. Links are not followed. */
export function walk(dir: string, skip: (path: string, name: string) => boolean = () => false, out: string[] = []): string[] {
  let entries: import("node:fs").Dirent[]
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const entry of entries) {
    if (out.length >= FILES_MAX) break
    const path = join(dir, entry.name)
    if (skip(path, entry.name)) continue
    if (entry.isDirectory()) walk(path, skip, out)
    else if (entry.isFile()) out.push(path)
  }
  return out
}

function parsed(text: string): unknown {
  try { return JSON.parse(text) } catch { return text }
}

/** Which of the values a file or its name holds. JSON is read as values, so that escaping hides nothing. */
export function inFile(needles: Needle[], path: string, name = ""): Set<string> {
  const hits = foundIn(needles, name)
  try {
    if (lstatSync(path).size > FILE_MAX) return hits
    const text = readFileSync(path, "utf8")
    // A mail hides what it says in base64 and quoted-printable.
    if (/\.eml$/i.test(path)) {
      const mail = readEml(readFileSync(path))
      foundIn(needles, [mail.from, mail.to, mail.cc, mail.subject, mail.text, mail.html ?? "", mail.attachments.map((a) => [a.name, a.data.toString("utf8")])], hits)
    }
    if (/\.(ndjson|jsonl)$/.test(path)) {
      for (const line of text.split("\n")) if (line) foundIn(needles, parsed(line), hits)
    } else foundIn(needles, path.endsWith(".json") ? parsed(text) : text, hits)
  } catch { /* gone, or not readable: nothing to report */ }
  return hits
}

type Head = { id: string; flow: string; parent?: string; forgotten: boolean }

function head(root: string, id: string): Head {
  try {
    const fd = openSync(join(runDir(root, id), "events.ndjson"), "r")
    let text = ""
    try {
      const chunk = Buffer.alloc(65_536)
      for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0 && !text.includes("\n"); n = readSync(fd, chunk, 0, chunk.length, null)) text += chunk.toString("utf8", 0, n)
    } finally { closeSync(fd) }
    const d = (JSON.parse(text.slice(0, text.indexOf("\n"))) as { data: { flow: string; parent?: { run: string }; forgotten?: object } }).data
    return { id, flow: d.flow, parent: d.parent?.run, forgotten: !!d.forgotten }
  } catch { return { id, flow: "?", forgotten: false } }
}

/** The definition of the flow a journal pins is the flow's text, not the person's data. */
function inJournal(needles: Needle[], path: string): Set<string> {
  const hits = new Set<string>()
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line) continue
    const event = parsed(line) as { type?: string; data?: Record<string, unknown> } | string
    if (typeof event === "string") foundIn(needles, event, hits)
    else foundIn(needles, event.type === "run_created" ? { ...event.data, def: undefined } : event.data, hits)
  }
  return hits
}

/** The runs that hold a value in their journal or folder, with the runs they started. */
export function traceRuns(root: string, needles: Needle[]): RunHit[] {
  const heads = runIds(root).map((id) => head(root, id))
  const labels = new Map<string, Set<string>>()
  for (const { id, forgotten } of heads) {
    const dir = runDir(root, id)
    const hits = new Set<string>()
    const files = walk(dir)
    for (const path of files) {
      const name = relative(dir, path)
      for (const label of name === "events.ndjson" ? inJournal(needles, path) : inFile(needles, path, name)) hits.add(label)
    }
    // A forget that was interrupted left files beside a journal that no longer says whose they were.
    if (forgotten && files.length > 1) hits.add("left over from a forget that was interrupted")
    if (hits.size) labels.set(id, hits)
  }
  const above = new Map(heads.map((h) => [h.id, h.parent]))
  for (const { id } of heads) {
    for (let up = above.get(id); up; up = above.get(up)) {
      if (!labels.has(up)) continue
      if (!labels.has(id)) labels.set(id, new Set([`started by ${up}`]))
      break
    }
  }
  // The outermost run that is going, from this one upwards.
  const going = (id: string | undefined): string | undefined => {
    if (!id || !above.has(id)) return
    try {
      const run = readRun(root, id)
      return going(above.get(id)) ?? (run && !TERMINAL.has(run.status) ? id : undefined)
    } catch { return }
  }
  return heads.filter((h) => labels.has(h.id)).map((h): RunHit => {
    const hit = { id: h.id, flow: h.flow, labels: [...labels.get(h.id)!], going: false, sent: false }
    try {
      const cancel = going(h.id)
      return { ...hit, going: !!cancel, ...(cancel ? { cancel } : {}), sent: readEvents(root, h.id).some((e) => e.type === "write_sent" || (e.type === "tool_called" && e.data.ok === true)) }
    } catch { return { ...hit, damaged: true } }
  })
}

/** Files of the project that hold a value, outside the runs, the records and `.git`. */
export function traceFiles(root: string, needles: Needle[]): FileHit[] {
  const skip = [join(root, ".flows", "runs"), join(root, ".flows", "records")]
  return walk(root, (path, name) => SKIP.has(name) || skip.includes(path) || name === ".lock").flatMap((path) => {
    const name = relative(root, path)
    const labels = inFile(needles, path, name)
    return labels.size ? [{ path: name, labels: [...labels] }] : []
  })
}

export const anyOf = (needles: Needle[], text: string) => found(needles, text).length > 0
