import { atTime } from "../def/functions/clock.ts"
import type { Json } from "../types.ts"
import type { Fold } from "./fold.ts"
import { unitKey } from "./fold.ts"

export type Scope = { [key: string]: Json }

/** `now` defaults to the start of `node`, and without one to the last event. */
export function scopeOf(fold: Fold, node?: string, index?: number, now = (node === undefined ? undefined : fold.nodes[node]?.now) ?? fold.at): Scope {
  const run = fold.run
  const nodes: Scope = {}
  for (const state of Object.values(run.nodes)) {
    const worktree = fold.nodes[state.id]!.worktrees[unitKey(index)] ?? state.worktree
    nodes[state.id] = { output: state.output ?? null, status: state.status, error: (state.error as Json | undefined) ?? null, visit: state.visit, worktree: (worktree as Json | undefined) ?? null, failed: (state.failed as Json | undefined) ?? [], artifacts: (state.artifacts as Json | undefined) ?? [] }
  }
  const scope: Scope = atTime({ inputs: run.inputs, nodes, run: { id: run.id, flow: run.flow }, state: fold.state ?? {} }, now)
  if (node !== undefined && index !== undefined) {
    scope.item = fold.nodes[node]!.items?.[index] ?? null
    scope.index = index
  }
  return scope
}

export function textOf(value: Json): string {
  if (value === null) return ""
  return typeof value === "string" ? value : JSON.stringify(value)
}
