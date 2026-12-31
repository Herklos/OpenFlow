// What a run did against what the case expected, and what no case reached.
import { equal } from "../def/expr-eval.ts"
import type { FlowDef, FlowRecord, Json, RunStatus } from "../types.ts"
import type { Case } from "./file.ts"
import type { CaseRun } from "./run.ts"

export type Difference = { what: string; expected: Json; actual: Json }

export const pathText = (path: CaseRun["path"]) => path.map((p) => (p.visit > 1 ? `${p.node}#${p.visit}` : p.node)).join(" -> ")

/** The first difference only: the ones after it usually follow from it. */
export function compare(test: Case, result: CaseRun): Difference | undefined {
  const { expect } = test
  const run = result.run!
  if (run.status !== expect.status) return { what: "status", expected: expect.status, actual: run.status }
  const chain = result.runs && runs(expect.runs ?? {}, result.runs)
  if (chain) return chain
  for (const [id, n] of Object.entries(expect.visits ?? {})) {
    const got = run.nodes[id]!.visit
    if (got !== n) return { what: `visits.${id}`, expected: n, actual: got }
  }
  let from = 0
  for (const [i, id] of (expect.path ?? []).entries()) {
    const at = result.path.findIndex((p, j) => j >= from && p.node === id)
    if (at < 0) {
      const after = i ? ` after ${expect.path!.slice(0, i).join(", ")}` : ""
      return { what: `path[${i}]`, expected: `${id} starts${after}`, actual: result.path.some((p) => p.node === id) ? `${id} only started earlier` : `${id} never started` }
    }
    from = at + 1
  }
  for (const id of expect.skipped ?? []) {
    const node = run.nodes[id]!
    if (node.status !== "skipped" && node.visit > 0) return { what: `skipped.${id}`, expected: "skipped", actual: node.status }
  }
  for (const [key, value] of Object.entries(expect.outputs ?? {})) {
    const got = (run.outputs as Record<string, Json> | undefined)?.[key] ?? null
    if (!equal(got, value)) return { what: `outputs.${key}`, expected: value, actual: got }
  }
  for (const [kind, wanted] of Object.entries(expect.records ?? {})) {
    const difference = records(kind, wanted, result.records![kind]!)
    if (difference) return difference
  }
}

/** How the runs of the followed flows ended. One nobody asked about has to succeed. */
function runs(wanted: Record<string, RunStatus[]>, started: NonNullable<CaseRun["runs"]>): Difference | undefined {
  for (const [flow, statuses] of Object.entries(wanted)) {
    const got = started.filter((one) => one.flow === flow).map((one) => one.run.status)
    if (!equal(got, statuses)) return { what: `runs.${flow}`, expected: statuses, actual: got }
  }
  // The first one is held to `expect.status`.
  const failed = started.slice(1).find(({ flow, run }) => !Object.hasOwn(wanted, flow) && run.status !== "succeeded")
  if (!failed) return
  const { flow, run } = failed
  return { what: `runs.${flow}`, expected: "succeeded", actual: `${run.status}${run.error ? `${run.error.node ? ` at "${run.error.node}"` : ""}: ${run.error.message}` : ""}` }
}

const valueOf = (record: FlowRecord, name: string): Json =>
  name === "id" || name === "title" || name === "status" || name === "body" ? record[name] : record.fields[name] ?? null

/** Each entry is matched by a record of its own; the entry with an `id` is held to that record. */
function records(kind: string, wanted: Record<string, Json>[], left: FlowRecord[]): Difference | undefined {
  if (!wanted.length && left.length) return { what: `records.${kind}`, expected: "none", actual: left.map((r) => r.id) }
  const free = new Set(left)
  const fits = (record: FlowRecord, entry: Record<string, Json>) => Object.entries(entry).every(([name, value]) => equal(valueOf(record, name), value))
  // Those with an id first, so that another entry does not take their record.
  const order = wanted.map((entry, i) => ({ entry, i })).sort((a, b) => Number(b.entry.id !== undefined) - Number(a.entry.id !== undefined))
  for (const { entry, i } of order) {
    const found = [...free].find((record) => fits(record, entry))
    if (found) {
      free.delete(found)
      continue
    }
    const what = `records.${kind}[${i}]`
    const same = left.find((record) => record.id === entry.id)
    // The closest record shows what differs.
    const near = same ?? [...free].sort((a, b) => score(b, entry) - score(a, entry))[0]
    if (!near) return { what, expected: entry, actual: left.length ? "every record is matched by another entry" : `no ${kind} record` }
    return { what, expected: entry, actual: Object.fromEntries([...new Set(["id", ...Object.keys(entry)])].map((name) => [name, valueOf(near, name)])) }
  }

  function score(record: FlowRecord, entry: Record<string, Json>): number {
    return Object.entries(entry).filter(([name, value]) => equal(valueOf(record, name), value)).length
  }
}

export type Coverage = { nodes: string[]; edges: string[]; total: { nodes: number; edges: number } }

/** The nodes and edges no case took. */
export function coverage(def: FlowDef, runs: CaseRun[]): Coverage {
  const nodes = new Set(runs.flatMap((r) => r.path.map((p) => p.node)))
  const edges = new Set(runs.flatMap((r) => r.taken))
  const label = (e: FlowDef["edges"][number]) => `${e.from} -> ${e.to}${e.on === "success" ? "" : ` (on ${e.on})`}${e.loop ? " (loop)" : e.when ? ` (when ${e.when})` : ""}`
  return {
    nodes: def.nodes.filter((n) => !nodes.has(n.id)).map((n) => n.id),
    edges: def.edges.filter((e) => !edges.has(e.id)).map(label),
    total: { nodes: def.nodes.length, edges: def.edges.length },
  }
}
