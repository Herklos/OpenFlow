// Run summaries, cached by journal size and mtime so hundreds of finished runs cost one stat each.
import { createHash } from "node:crypto"
import { statSync } from "node:fs"
import { addUsage } from "../run/fold.ts"
import { journalPath } from "../run/journal.ts"
import { readRun, runIds } from "../run/read.ts"
import type { NodeStatus, RunState, Usage } from "../types.ts"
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
  const { id, flow, title, status, trigger, parent, created_at, started_at, first_started_at, ended_at, usage, error } = run
  const steps = Object.fromEntries(Object.values(run.nodes).map((n) => [n.id, n.status]))
  const track = Object.fromEntries(Object.entries(run.edges).map(([edge, state]) => [edge, state.status]))
  const held = Object.values(run.nodes).filter((n) => n.held?.why === "paused").map((n) => n.id)
  const def_hash = createHash("sha256").update(JSON.stringify(run.def)).digest("hex").slice(0, 16)
  return { id, flow, title, status, trigger, parent, created_at, started_at, first_started_at, ended_at, usage, usage_total: usage, nodes, active, error, flow_title: run.def.title, def_hash, steps, track, ...(held.length ? { held } : {}), ...(run.waits_for ? { waits_for: run.waits_for } : {}) }
}

/** Every child run counts once, under its own parent; the cached summaries are not changed. */
function withTotals(summaries: RunSummary[]): RunSummary[] {
  const children = new Map<string, RunSummary[]>()
  for (const run of summaries) if (run.parent) children.set(run.parent.run, [...(children.get(run.parent.run) ?? []), run])
  const add = (total: Usage, run: RunSummary): Usage => {
    addUsage(total, run.usage)
    for (const child of children.get(run.id) ?? []) add(total, child)
    return total
  }
  return summaries.map((run) => (children.has(run.id) ? { ...run, usage_total: add({}, run) } : run))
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
  const list = (): RunSummary[] => withTotals(scan().map((e) => e.summary)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  return { scan, list }
}

export type RunIndex = ReturnType<typeof createRunIndex>
