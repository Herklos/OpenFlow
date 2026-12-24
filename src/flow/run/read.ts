// Read-only views of the journals, for the CLI and the web server.
import { existsSync, readdirSync, statSync } from "node:fs"
import { EventLog } from "../../events.ts"
import type { FlowEvent, RunState } from "../types.ts"
import { foldAll } from "./fold.ts"
import { hydrate, journalPath, runsDir } from "./journal.ts"

export function runIds(root: string): string[] {
  try {
    return readdirSync(runsDir(root)).filter((name) => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name) && existsSync(journalPath(root, name))).sort()
  } catch { return [] }
}

export function readEvents(root: string, id: string, after = 0): FlowEvent[] {
  const events = EventLog.openReadOnly(journalPath(root, id)).events as FlowEvent[]
  return after > 0 ? events.filter((e) => e.seq > after) : events
}

const cache = new Map<string, { size: number; mtime: number; run: RunState }>()

export function readRun(root: string, id: string): RunState | undefined {
  let path: string
  let stat: ReturnType<typeof statSync>
  try {
    path = journalPath(root, id)
    stat = statSync(path)
  } catch { return }
  const hit = cache.get(path)
  if (hit && hit.size === stat.size && hit.mtime === stat.mtimeMs) return structuredClone(hit.run)
  const fold = foldAll(readEvents(root, id).map((e) => hydrate(root, id, e)), id)
  if (!fold) return
  cache.set(path, { size: Number(stat.size), mtime: Number(stat.mtimeMs), run: fold.run })
  return structuredClone(fold.run)
}

/** Newest first. A journal that cannot be read is left out; `verifyRun` says why. */
export function listRuns(root: string): RunState[] {
  const out: RunState[] = []
  for (const id of runIds(root)) {
    try {
      const run = readRun(root, id)
      if (run) out.push(run)
    } catch { continue }
  }
  return out.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
}

export function verifyRun(root: string, id: string): ReturnType<typeof EventLog.verify> {
  return EventLog.verify(journalPath(root, id))
}
