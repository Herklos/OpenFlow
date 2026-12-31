// Read-only views of the journals, for the CLI and the web server.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { EventLog } from "../../events.ts"
import type { FlowEvent, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { foldAll, TERMINAL, type Fold } from "./fold.ts"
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

/** With the items of each list, which a `RunState` does not name. Read anew each time. */
export const readFold = (root: string, id: string): Fold | undefined => foldAll(readEvents(root, id).map((e) => hydrate(root, id, e)), id)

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
  const fold = readFold(root, id)
  if (!fold) return
  cache.set(path, { size: Number(stat.size), mtime: Number(stat.mtimeMs), run: fold.run })
  return structuredClone(fold.run)
}

/** The flow and title of a run from its first line alone, for a search that must not fold every journal. */
export function runHead(root: string, id: string): { id: string; flow: string; title?: string; created_at: string } | undefined {
  try {
    const text = readFileSync(journalPath(root, id), "utf8")
    const first = JSON.parse(text.slice(0, text.indexOf("\n"))) as FlowEvent
    const { flow, title } = first.data as { flow: string; title?: string }
    return { id, flow, title, created_at: first.ts }
  } catch { return }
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

const needsCache = new Map<string, { size: number; mtime: number; needs: NeedItem[] }>()

function runNeeds(root: string, id: string): NeedItem[] {
  const path = journalPath(root, id)
  const { size, mtimeMs: mtime } = statSync(path)
  const hit = needsCache.get(path)
  if (hit && hit.size === size && hit.mtime === mtime) return hit.needs
  // A run already read and found ended asks nothing: its journal is not folded a second time.
  const read = cache.get(path)
  if (read && read.size === size && read.mtime === mtime && TERMINAL.has(read.run.status)) return []
  const fold = readFold(root, id)
  const needs: NeedItem[] = []
  if (fold && !TERMINAL.has(fold.run.status)) {
    for (const node of fold.run.def.nodes) {
      for (const unit of Object.values(fold.nodes[node.id]!.units)) {
        if (!unit.request) continue
        needs.push({ run: id, flow: fold.run.flow, title: fold.run.title, node: node.id, node_title: node.title, index: unit.request.picking ? undefined : unit.index, request: unit.request })
      }
    }
  }
  needsCache.set(path, { size, mtime, needs })
  return needs
}

/** What `Engine.needs()` answers, from the journals alone. Oldest first. */
export function readNeeds(root: string): NeedItem[] {
  const out: NeedItem[] = []
  for (const id of runIds(root)) {
    try { out.push(...structuredClone(runNeeds(root, id))) } catch { continue }
  }
  return out.sort((a, b) => a.request.since.localeCompare(b.request.since))
}
