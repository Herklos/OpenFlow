// What a run did against what the case expected, and what no case reached.
import { equal } from "../def/expr-eval.ts"
import type { FlowDef, Json } from "../types.ts"
import type { Case } from "./file.ts"
import type { CaseRun } from "./run.ts"

export type Difference = { what: string; expected: Json; actual: Json }

export const pathText = (path: CaseRun["path"]) => path.map((p) => (p.visit > 1 ? `${p.node}#${p.visit}` : p.node)).join(" -> ")

/** The first difference only: the ones after it usually follow from it. */
export function compare(test: Case, result: CaseRun): Difference | undefined {
  const { expect } = test
  const run = result.run!
  if (run.status !== expect.status) return { what: "status", expected: expect.status, actual: run.status }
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
