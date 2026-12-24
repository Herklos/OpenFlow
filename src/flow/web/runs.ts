// Run summaries, cached by journal size and mtime so hundreds of finished runs cost one stat each.
import { statSync } from "node:fs"
import { journalPath } from "../run/journal.ts"
import { readRun, runIds } from "../run/read.ts"
import type { NodeStatus, RunState } from "../types.ts"
import type { RunSummary } from "./contract.ts"

export type Entry = { size: number; mtime: number; seq: number; summary: RunSummary }

const ACTIVE = new Set<NodeStatus>(["running", "waiting", "retrying", "interrupted"])

export function summarize(run: RunState): RunSummary {
  const nodes: RunSummary["nodes"] = {}
  const active: string[] = []
  for (const node of Object.values(run.nodes)) {
    nodes[node.status] = (nodes[node.status] ?? 0) + 1
    if (ACTIVE.has(node.status)) active.push(node.id)
  }
  const { id, flow, title, status, trigger, parent, created_at, started_at, ended_at, usage, error } = run
  return { id, flow, title, status, trigger, parent, created_at, started_at, ended_at, usage, nodes, active, error }
}

export function createRunIndex(root: string) {
  const cache = new Map<string, Entry>()
  /** Every readable run. A journal that cannot be read is left out. */
  const scan = (): Entry[] => {
    const out: Entry[] = []
    const seen = new Set<string>()
    for (const id of runIds(root)) {
      try {
        const { size, mtimeMs: mtime } = statSync(journalPath(root, id))
        let entry = cache.get(id)
        if (!entry || entry.size !== size || entry.mtime !== mtime) {
          const run = readRun(root, id)
          if (!run) continue
          entry = { size, mtime, seq: run.seq, summary: summarize(run) }
          cache.set(id, entry)
        }
        seen.add(id)
        out.push(entry)
      } catch { continue }
    }
    for (const id of cache.keys()) if (!seen.has(id)) cache.delete(id)
    return out
  }
  const list = (): RunSummary[] => scan().map((e) => e.summary).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  return { scan, list }
}

export type RunIndex = ReturnType<typeof createRunIndex>
