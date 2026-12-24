// One hash-chained NDJSON journal per run. The host holds .flows/.lock, so runs are not locked one by one.
import { createHash } from "node:crypto"
import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, statSync, truncateSync, writeSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { EventLog, hashEvent } from "../../events.ts"
import { maskData } from "../connect/mask.ts"
import type { FlowEvent, Json } from "../types.ts"

const GENESIS = "0".repeat(64)
export const SPILL_BYTES = 256 * 1024
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

export function runsDir(root: string): string {
  return join(root, ".flows", "runs")
}

export function runDir(root: string, run: string): string {
  if (!RUN_ID.test(run)) throw new Error(`not a run id: ${run}`)
  return join(runsDir(root), run)
}

export function journalPath(root: string, run: string): string {
  return join(runDir(root, run), "events.ndjson")
}

export function nodeDir(root: string, run: string, node: string, visit: number, index?: number): string {
  return join(runDir(root, run), "nodes", node, index === undefined ? String(visit) : `${visit}.${index}`)
}

export class Journal {
  private fd: number
  private last: string
  private seq: number
  readonly events: FlowEvent[]

  private constructor(path: string, events: FlowEvent[]) {
    this.events = events
    this.last = events.at(-1)?.hash ?? GENESIS
    this.seq = events.length
    this.fd = openSync(path, "a")
  }

  /** Replays the file and drops a torn last line so the next append starts clean. Throws on a broken chain. */
  static open(path: string): Journal {
    mkdirSync(dirname(path), { recursive: true })
    const checked = EventLog.verifiedBytes(path)
    if (!checked.ok) throw new Error(`journal corrupt at line ${checked.line}: ${checked.reason}`)
    const events = EventLog.openReadOnly(path).events as FlowEvent[]
    if (checked.tornBytes > 0) truncateSync(path, Buffer.byteLength(readFileSync(path)) - checked.tornBytes)
    if (events.length && !readFileSync(path, "utf8").endsWith("\n")) appendFileSync(path, "\n")
    return new Journal(path, events)
  }

  append(type: string, data: Record<string, unknown>, ts: string): FlowEvent {
    const clean = maskData(JSON.parse(JSON.stringify(data)) as Record<string, unknown>)
    const base = { seq: this.seq + 1, ts, type, data: clean, prev: this.last }
    const event: FlowEvent = { ...base, hash: hashEvent(base) }
    writeSync(this.fd, `${JSON.stringify(event)}\n`)
    fsyncSync(this.fd)
    this.events.push(event)
    this.last = event.hash
    this.seq++
    return event
  }

  close() {
    if (this.fd >= 0) closeSync(this.fd)
    this.fd = -1
  }
}

const isRef = (v: unknown): v is { $file: string } =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "$file" in v

const SPILLABLE = ["output", "outputs", "items", "item"]

/** Big values move to a file beside the journal. A literal {$file} value is moved too, so every ref in a journal is ours. */
export function spill(root: string, run: string, data: Record<string, unknown>): Record<string, unknown> {
  let out = maskData(data)
  data = out
  for (const key of SPILLABLE) {
    const value = data[key]
    if (value === undefined || value === null) continue
    const text = JSON.stringify(value)
    if (Buffer.byteLength(text) <= SPILL_BYTES && !isRef(value)) continue
    const name = `${key}-${createHash("sha256").update(text).digest("hex").slice(0, 16)}.json`
    const folder = typeof data.node === "string" ? nodeDir(root, run, data.node, Number(data.visit ?? 0), data.index as number | undefined) : runDir(root, run)
    mkdirSync(folder, { recursive: true })
    const file = join(folder, name)
    const fd = openSync(file, "w")
    try {
      writeSync(fd, text)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    out = { ...out, [key]: { $file: file.slice(runDir(root, run).length + 1) } }
  }
  return out
}

export function hydrate(root: string, run: string, event: FlowEvent): FlowEvent {
  let data = event.data
  for (const key of SPILLABLE) {
    const value = data[key]
    if (!isRef(value)) continue
    const base = runDir(root, run)
    const file = resolve(base, String(value.$file))
    let loaded: Json = null
    if (file.startsWith(base + sep)) {
      try { loaded = JSON.parse(readFileSync(file, "utf8")) as Json } catch { loaded = null }
    }
    data = { ...data, [key]: loaded }
  }
  return data === event.data ? event : { ...event, data }
}

/**
 * `hydrate` over a list, loading at most `max` bytes of files; later references stay as they are.
 * The first one is always loaded, so every value can be read by asking from the event before it.
 */
export function hydrateUpTo(root: string, run: string, events: FlowEvent[], max: number): FlowEvent[] {
  let used = 0
  return events.map((event) => {
    let size = 0
    for (const key of SPILLABLE) {
      const value = event.data[key]
      if (!isRef(value)) continue
      try { size += statSync(resolve(runDir(root, run), String(value.$file))).size } catch { /* hydrate gives null */ }
    }
    if (!size || (used && used + size > max)) return event
    used += size
    return hydrate(root, run, event)
  })
}
