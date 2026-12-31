// What a run has used: its own attempts, and the runs it called. Kept while the journal is folded, so that an expression
// that reads a cost gives the same when the journal is read again.
import type { RunState, Usage } from "../../types.ts"
import type { Fold } from "../fold.ts"

const COUNTS = ["input_tokens", "output_tokens", "cost_usd", "estimated_usd"] as const

export function addUsage(total: Usage, add?: Usage) {
  if (!add) return
  for (const key of COUNTS) if (add[key] !== undefined) total[key] = (total[key] ?? 0) + add[key]!
}

const dollars = (n: number) => Math.round(n * 1e6) / 1e6

/** Dollars, with the runs it called. A model whose price nobody knows adds nothing. */
export const costOf = (run: RunState): number => dollars((run.usage.cost_usd ?? 0) + (run.called?.cost_usd ?? 0))

/** The same of one node, over all its visits. */
export const nodeCost = (fold: Fold, node: string): number => dollars(fold.nodes[node]!.cost ?? 0)

/** What a called run hands to the one that called it. */
export function usedBy(run: RunState): Usage | undefined {
  const all: Usage = {}
  addUsage(all, run.usage)
  addUsage(all, run.called)
  return Object.keys(all).length ? all : undefined
}

export function foldUsage(fold: Fold, node: string, usage?: Usage) {
  addUsage(fold.run.usage, usage)
  fold.nodes[node]!.cost = (fold.nodes[node]!.cost ?? 0) + (usage?.cost_usd ?? 0)
}

/** `call` names the called run. One that goes on after a retry tells all it has used again, so only what is new counts. */
export function foldCalled(fold: Fold, node: string, call: string, usage?: Usage) {
  if (!usage) return
  const before = fold.called[call] ?? {}
  const more: Usage = Object.fromEntries(COUNTS.filter((key) => usage[key] !== undefined).map((key) => [key, usage[key]! - (before[key] ?? 0)]))
  fold.called[call] = usage
  addUsage(fold.run.called ??= {}, more)
  fold.nodes[node]!.cost = (fold.nodes[node]!.cost ?? 0) + (more.cost_usd ?? 0)
}
