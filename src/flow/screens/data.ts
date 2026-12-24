// What every screen reads: run summaries, full runs only when asked for, and the runs that are a screen's cards.
import { statSync } from "node:fs"
import { evaluate } from "../def/index.ts"
import { journalPath } from "../run/journal.ts"
import { readNeeds, readRun } from "../run/read.ts"
import type { FlowsConfig, Json, LoadedDomain, LoadedFlow, NodeStatus, RunState } from "../types.ts"
import type { NeedItem, RunSummary, ScreenBase, ScreenCard } from "../web/contract.ts"

export type ScreenData = {
  root: string
  config: FlowsConfig
  flows: LoadedFlow[]
  domains: LoadedDomain[]
  /** Newest first. */
  runs: RunSummary[]
  now: number
  /** Cached by journal size and mtime; callers must not change it. */
  run: (id: string) => RunState | undefined
  needs: () => NeedItem[]
  byId: Map<string, RunSummary>
  children: Map<string, RunSummary[]>
}

export const DONE: ReadonlySet<string> = new Set(["succeeded", "failed", "cancelled"])
const ACTIVE_MAX = 10

export const cut = (text: string, max = 200): string => {
  const line = text.replace(/[\u0000-\u001F\u007F-\u009F]+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 3)}...` : line
}

const runCache = new Map<string, { size: number; mtime: number; run: RunState }>()

export function fullRun(root: string, id: string): RunState | undefined {
  try {
    const path = journalPath(root, id)
    const { size, mtimeMs: mtime } = statSync(path)
    const hit = runCache.get(path)
    if (hit && hit.size === size && hit.mtime === mtime) return hit.run
    const run = readRun(root, id)
    if (run) runCache.set(path, { size, mtime, run })
    return run
  } catch { return undefined }
}

export function screenData(input: Pick<ScreenData, "root" | "config" | "flows" | "domains" | "runs"> & { now?: number }): ScreenData {
  const byId = new Map(input.runs.map((run) => [run.id, run]))
  const children = new Map<string, RunSummary[]>()
  for (const run of input.runs) {
    if (!run.parent) continue
    const list = children.get(run.parent.run)
    if (list) list.push(run)
    else children.set(run.parent.run, [run])
  }
  let needs: NeedItem[] | undefined
  return { ...input, now: input.now ?? Date.now(), run: (id) => fullRun(input.root, id), needs: () => (needs ??= readNeeds(input.root)), byId, children }
}

export const flowTitles = (data: ScreenData, names: string[]): ScreenBase["flows"] =>
  names.map((name) => ({ name, title: data.flows.find((flow) => flow.name === name)?.def?.title }))

/** A run is a card when its flow is in scope and no run above it is: its parent's card stands for it. */
export function cardRuns(data: ScreenData, scope: ReadonlySet<string>): RunSummary[] {
  return data.runs.filter((run) => {
    if (!scope.has(run.flow)) return false
    let above = run.parent && data.byId.get(run.parent.run)
    while (above) {
      if (scope.has(above.flow)) return false
      above = above.parent && data.byId.get(above.parent.run)
    }
    return true
  })
}

/** The run and every run it is a child of, nearest first. */
export function lineage(data: ScreenData, id: string): string[] {
  const out: string[] = []
  for (let run = data.byId.get(id); run && !out.includes(run.id); run = run.parent && data.byId.get(run.parent.run)) out.push(run.id)
  return out
}

/** Nodes at work below a run: `ids` has subflow nodes too, `leaves` only where the work is. */
export function activeNodes(data: ScreenData, summary: RunSummary): { ids: Set<string>; leaves: ScreenCard["active"] } {
  const ids = new Set<string>()
  const leaves: ScreenCard["active"] = []
  const walk = (run: RunSummary, depth: number) => {
    if (DONE.has(run.status) || depth > 10) return
    const full = run.active.length ? data.run(run.id) : undefined
    for (const node of run.active) {
      ids.add(node)
      const below = (data.children.get(run.id) ?? []).filter((child) => child.parent!.node === node && !DONE.has(child.status) && child.active.length)
      if (below.length) {
        for (const child of below) walk(child, depth + 1)
        continue
      }
      const title = full?.def.nodes.find((n) => n.id === node)?.title ?? node
      const status: NodeStatus = full?.nodes[node]?.status ?? "running"
      leaves.push({ run: run.id, node, title: cut(title), status, ...(full?.nodes[node]?.held ? { held: true } : {}) })
    }
  }
  walk(summary, 0)
  return { ids, leaves }
}

const waitingCache = new WeakMap<ScreenData, Set<string>>()

/** Runs, with their ancestors, where a person has to act. */
export function waitingRuns(data: ScreenData): Set<string> {
  let out = waitingCache.get(data)
  if (out) return out
  out = new Set<string>()
  for (const need of data.needs()) for (const id of lineage(data, need.run)) out.add(id)
  for (const run of data.runs) {
    if (run.status === "paused" && data.run(run.id)?.pause?.reason === "budget") for (const id of lineage(data, run.id)) out.add(id)
  }
  waitingCache.set(data, out)
  return out
}

export function duration(data: ScreenData, run: RunSummary): number | undefined {
  const from = run.first_started_at ?? run.started_at
  if (!from) return undefined
  const end = run.ended_at ? Date.parse(run.ended_at) : DONE.has(run.status) ? undefined : data.now
  return end === undefined ? undefined : Math.max(0, end - Date.parse(from))
}

export function card(data: ScreenData, run: RunSummary, active = activeNodes(data, run)): ScreenCard {
  const out: ScreenCard = {
    run: run.id, flow: run.flow, status: run.status, trigger: run.trigger,
    active: active.leaves.slice(0, ACTIVE_MAX), active_count: active.leaves.length,
    waiting: waitingRuns(data).has(run.id), created_at: run.created_at,
  }
  if (run.title) out.title = cut(run.title)
  const started = run.first_started_at ?? run.started_at
  if (started) out.started_at = started
  if (run.ended_at) out.ended_at = run.ended_at
  const ms = duration(data, run)
  if (ms !== undefined) out.duration_ms = ms
  if (run.usage_total.cost_usd !== undefined) out.cost_usd = run.usage_total.cost_usd
  if (run.error) out.error = cut(run.error.message)
  return out
}

/** Collects what went wrong while a screen was resolved, each distinct failure once. */
export function problemList() {
  const list: ScreenBase["problems"] = []
  const seen = new Set<string>()
  const add = (path: string, message: string, run?: string) => {
    const key = `${path}\0${message}`
    if (seen.has(key)) return
    seen.add(key)
    list.push(run ? { path, message: cut(message), run } : { path, message: cut(message) })
  }
  return { list, add }
}

export type Report = ReturnType<typeof problemList>

/** `run`, `nodes` and `inputs`, as a screen's expressions see them. */
export function runScope(data: ScreenData, summary: RunSummary, run: RunState): Record<string, Json> {
  const nodes = Object.fromEntries(Object.values(run.nodes).map((n) => [n.id, {
    output: n.output ?? null, status: n.status, error: (n.error as Json | undefined) ?? null, visit: n.visit, worktree: (n.worktree as Json | undefined) ?? null,
  }]))
  const about = {
    id: run.id, flow: run.flow, title: run.title ?? null, status: run.status, trigger: run.trigger, inputs: run.inputs, outputs: run.outputs ?? null,
    error: (run.error as Json | undefined) ?? null, created_at: run.created_at, started_at: run.first_started_at ?? run.started_at ?? null, ended_at: run.ended_at ?? null,
    duration_ms: duration(data, summary) ?? null, cost_usd: summary.usage_total.cost_usd ?? null,
  }
  return { run: about, nodes, inputs: run.inputs }
}

/** A failing expression is a problem of the screen, never a broken screen. */
export function evaluateSafely(report: Report, path: string, expression: string, scope: Record<string, Json>, run: string): Json {
  try {
    return evaluate(expression, scope)
  } catch (error) {
    report.add(path, (error as Error).message, run)
    return null
  }
}
