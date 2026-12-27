// What the calls to a model used and cost, from the journal. Pure.
import type { FlowEvent, Usage } from "../../../../../src/flow/types.ts"

export type StepCost = { node: string; calls: number; failed: number; tokens: number; cost: number; /** Calls that used tokens and came back with no cost. */ unpriced: number; /** From the first call's start to the last one's end, working time only. */ ms: number }

export const tokensOf = (u: Usage | undefined): number => (u?.input_tokens ?? 0) + (u?.output_tokens ?? 0)
/** opencode gives 0 for a model without a price, such as one of a subscription. */
export const isUnpriced = (u: Usage | undefined): boolean => !!u && tokensOf(u) > 0 && !u.cost_usd

/** Every call of the run, retries and loops included, by step. The dearest first. */
export function costBySteps(events: FlowEvent[], at: number | null = null): StepCost[] {
  const rows = new Map<string, StepCost>()
  const started = new Map<string, number>()
  for (const { type, ts, data } of events) {
    if (at !== null && Date.parse(ts) > at) break
    const d = data as { node?: string; index?: number; attempt?: number; status?: string; usage?: Usage }
    if (!d.node) continue
    const key = `${d.node}/${d.index ?? ""}`
    if (type === "attempt_started") started.set(key, Date.parse(ts))
    if (type !== "attempt_finished" || !d.usage) continue
    const row = rows.get(d.node) ?? { node: d.node, calls: 0, failed: 0, tokens: 0, cost: 0, unpriced: 0, ms: 0 }
    row.calls++
    if (d.status === "failed") row.failed++
    row.tokens += tokensOf(d.usage)
    row.cost += d.usage.cost_usd ?? 0
    if (isUnpriced(d.usage)) row.unpriced++
    if (started.has(key)) row.ms += Date.parse(ts) - started.get(key)!
    rows.set(d.node, row)
  }
  return [...rows.values()].filter((r) => r.tokens || r.cost).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
}

/** What calls cost: a small sum keeps the digits that say something. */
export function spentText(n: number): string {
  if (n && n < 0.001) return "under $0.001"
  return `$${n.toFixed(n < 1 ? 3 : 2)}`
}

export const shortCount = (n: number): string => (n < 1000 ? String(n) : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}k` : `${(n / 1_000_000).toFixed(1)}M`)
