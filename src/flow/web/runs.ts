// Run summaries, cached by journal size and mtime so hundreds of finished runs cost one stat each.
import { createHash } from "node:crypto"
import { statSync } from "node:fs"
import { addUsage } from "../run/state/cost.ts"
import { journalPath } from "../run/journal.ts"
import { readRun, runIds } from "../run/read.ts"
import type { NodeStatus, RunState, Usage } from "../types.ts"
import type { RunPayload, RunSummary } from "./contract.ts"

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
  return { id, flow, title, status, trigger, parent, created_at, started_at, first_started_at, ended_at, usage, usage_total: usage, ...(run.cause ? { after: run.cause.run } : {}), nodes, active, error, flow_title: run.def.title, def_hash, steps, track, ...(held.length ? { held } : {}), ...(run.waits_for ? { waits_for: run.waits_for } : {}) }
}

type Sum = { usage: Usage; /** What the runs that came after it add. */ after: Usage; runs: number }

/**
 * A run counts once: under the run that called it, or after the run that set it off. A journal lost or written by hand could
 * name a run that came later, so one that is still being added up adds nothing. The cached summaries are not changed.
 */
function withTotals(summaries: RunSummary[]): RunSummary[] {
  const called = new Map<string, RunSummary[]>()
  const next = new Map<string, RunSummary[]>()
  const put = (map: Map<string, RunSummary[]>, key: string, run: RunSummary) => {
    const held = map.get(key)
    if (held) held.push(run)
    else map.set(key, [run])
  }
  for (const run of summaries) {
    if (run.parent) put(called, run.parent.run, run)
    else if (run.after) put(next, run.after, run)
  }
  const sums = new Map<string, Sum>()
  const add = (run: RunSummary): Sum => {
    const known = sums.get(run.id)
    if (known) return known
    const sum: Sum = { usage: {}, after: {}, runs: 0 }
    sums.set(run.id, { usage: {}, after: {}, runs: 0 })
    addUsage(sum.usage, run.usage)
    for (const child of called.get(run.id) ?? []) {
      const { usage, after, runs } = add(child)
      addUsage(sum.usage, usage)
      addUsage(sum.after, after)
      sum.runs += runs
    }
    for (const later of next.get(run.id) ?? []) {
      const { usage, after, runs } = add(later)
      addUsage(sum.after, usage)
      addUsage(sum.after, after)
      sum.runs += runs + 1
    }
    sums.set(run.id, sum)
    return sum
  }
  return summaries.map((run) => {
    if (!called.has(run.id) && !next.has(run.id)) return run
    const { usage, after, runs } = add(run)
    if (!runs) return { ...run, usage_total: usage }
    const all = { ...usage }
    addUsage(all, after)
    return { ...run, usage_total: usage, chain: { runs, usage: all } }
  })
}

const NEXT = 50

/** For the page of a run with a `chain`: the runs that came straight after it or after one it called. */
export function chainOf(runs: RunSummary[], run: RunSummary): NonNullable<RunPayload["chain"]> {
  const own = new Set([run.id])
  // A called run is newer than its caller, and the list has the newest first.
  for (const one of runs.toReversed()) if (one.parent && own.has(one.parent.run)) own.add(one.id)
  const next = runs.filter((one) => !one.parent && one.after !== undefined && own.has(one.after))
  return {
    ...run.chain!, count: next.length,
    next: next.slice(0, NEXT).map(({ id, flow, title, flow_title, status, usage_total, chain }) => ({ id, flow, title, flow_title, status, runs: chain?.runs ?? 0, usage: chain?.usage ?? usage_total })),
  }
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
