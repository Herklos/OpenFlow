// What is left of a run that held a person's data: the same events with only what says how the run went, so that
// statistics and spending keep their sums, chained anew so that `verify` passes.
import { closeSync, fsyncSync, openSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs"
import { join } from "node:path"
import { hashEvent } from "../../events.ts"
import { hydrate, journalPath, runDir } from "../run/journal.ts"
import { readEvents } from "../run/read.ts"
import type { FlowEvent, Json } from "../types.ts"
import { scrubbed, type Needle } from "./match.ts"

export const FORGOTTEN = "(forgotten)"

/** Keys that hold ids, counts, times, names the flow gave, and money. Every other key is dropped. */
const KEPT = ["id", "flow", "trigger", "parent", "cause", "via", "node", "visit", "index", "attempt", "status", "choice", "by", "rule", "model", "usage", "called", "exit_code",
  "reason", "spent", "day", "reset", "forced", "all", "edges", "loop", "run", "until", "connection", "tool", "ok", "order", "needs", "off", "exhausted", "skipped", "picking", "now", "providers", "suspended"]

type Data = Record<string, unknown>
const errorOf = (error: unknown) => ({ code: (error as { code?: string } | undefined)?.code ?? "failed", message: FORGOTTEN })

function bare(type: string, data: Data, needles: Needle[], mark: { at: string; by: string }): Data {
  const out: Data = Object.fromEntries(Object.entries(data).filter(([key]) => KEPT.includes(key)))
  // A trigger may name what set it off: a file, a key.
  if (data.cause !== undefined) out.cause = scrubbed(needles, data.cause as Json, FORGOTTEN)
  if (data.error) out.error = errorOf(data.error)
  if (Array.isArray(data.failed)) out.failed = data.failed.map((f) => ({ index: (f as { index: number }).index, error: errorOf((f as Data).error) }))
  else if (data.failed !== undefined) out.failed = data.failed
  if (Array.isArray(data.items)) out.items = data.items.map(() => null)
  if (data.picked) {
    const { id, index } = data.picked as Data
    out.picked = { id, index, why: FORGOTTEN }
  }
  if (data.request) {
    const { kind, options, since } = data.request as { kind: string; options: { id: string }[]; since: string }
    out.request = { kind, since, prompt: FORGOTTEN, fields: {}, options: options.map(({ id }) => ({ id, label: id })) }
  }
  if (type === "run_created") {
    Object.assign(out, { def: scrubbed(needles, data.def as Json, FORGOTTEN), inputs: {}, title: FORGOTTEN, forgotten: mark })
  }
  if (type === "chat_message") out.text = ""
  return out
}

export function stubRun(root: string, id: string, needles: Needle[], mark: { at: string; by: string }): void {
  const events = readEvents(root, id).map((event) => hydrate(root, id, event))
  let prev = "0".repeat(64)
  const lines = events.map(({ seq, ts, type, data }): string => {
    const base = { seq, ts, type, data: JSON.parse(JSON.stringify(bare(type, data, needles, mark))) as Data, prev }
    const event: FlowEvent = { ...base, hash: hashEvent(base) }
    prev = event.hash
    return `${JSON.stringify(event)}\n`
  })
  const path = journalPath(root, id)
  const temp = `${path}.forget.tmp`
  const fd = openSync(temp, "w")
  try {
    writeSync(fd, lines.join(""))
    fsyncSync(fd)
  } finally { closeSync(fd) }
  renameSync(temp, path)
  const dir = runDir(root, id)
  for (const name of readdirSync(dir)) if (name !== "events.ndjson") rmSync(join(dir, name), { recursive: true, force: true })
}
