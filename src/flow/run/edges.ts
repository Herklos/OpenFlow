// What follows a finished node (rules 2, 4, 5) and what a finished run returns.
import { evaluate, loopRegion, out, renderTemplate } from "../def/index.ts"
import type { FlowEdge, Json } from "../types.ts"
import type { Fold } from "./fold.ts"
import { scopeOf } from "./scope.ts"

export type Resolution = { node: string; edges: Record<string, "taken" | "not_taken">; loop?: { edge: string; reset: string[]; renew?: string[] }; exhausted?: boolean }

export function resolveEdges(fold: Fold, id: string): Resolution {
  const run = fold.run
  const node = run.nodes[id]!
  const scope = { ...scopeOf(fold), output: node.output ?? null, status: node.status, error: (node.error as Json | undefined) ?? null }
  const failed = node.status === "failed"
  const on = (edge: FlowEdge) => edge.on === "always" || (edge.on === "failure" ? failed : !failed)
  const holds = (edge: FlowEdge) => !edge.when || !!evaluate(edge.when, scope)
  const outgoing = out(run.def, id)
  const result: Resolution = { node: id, edges: {} }
  let overdue = false
  for (const edge of outgoing) {
    if (!edge.loop) continue
    result.edges[edge.id] = "not_taken"
    if (result.loop || edge.on === "exhausted" || !on(edge) || !holds(edge)) continue
    if (run.edges[edge.id]!.loops >= edge.loop.max) overdue = true
    else {
      const reset = loopRegion(run.def, edge.to)
      // Renewing edges keep their own counts, so two of them can not renew each other for ever.
      const renew = edge.loop.renew ? run.def.edges.filter((e) => e.loop && !e.loop.renew && e.id !== edge.id && reset.includes(e.from)).map((e) => e.id) : []
      result.loop = { edge: edge.id, reset, ...(renew.length ? { renew } : {}) }
      result.edges[edge.id] = "taken"
    }
  }
  const exhausted = overdue && !result.loop
  for (const edge of outgoing) {
    if (edge.loop) continue
    const match = edge.on === "exhausted" ? exhausted : on(edge)
    result.edges[edge.id] = match && holds(edge) ? "taken" : "not_taken"
  }
  if (exhausted && !outgoing.some((e) => e.on === "exhausted")) result.exhausted = true
  return result
}

export function runOutputs(fold: Fold): Record<string, Json> {
  const run = fold.run
  const scope = scopeOf(fold)
  if (run.def.outputs) {
    return Object.fromEntries(Object.entries(run.def.outputs).map(([key, value]) =>
      [key, typeof value === "string" && !value.includes("{{") ? evaluate(value, scope) : renderTemplate(value, scope)]))
  }
  const ends = run.def.nodes.filter((n) => !out(run.def, n.id).some((e) => !e.loop))
  return Object.fromEntries(ends.map((n) => [n.id, run.nodes[n.id]!.output ?? null]))
}
