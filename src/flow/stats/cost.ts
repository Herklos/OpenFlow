// What a run of a flow has cost before: the middle and the high end of the runs that succeeded lately.
import { usd } from "../limits/price.ts"
import type { RunStatus, Usage } from "../types.ts"
import type { FlowCost } from "../web/contract.ts"
import { DAY_MS, percentile } from "./compute.ts"

export const COST_DAYS = 30
/** Fewer runs say nothing about the next one. */
export const COST_RUNS = 3

/** What a RunState and a RunSummary both hold. `usage` is the run's own, without its subflows. */
export type CostRun = { id: string; flow: string; status: RunStatus; parent?: { run: string }; ended_at?: string; usage: Usage }

const round = (n: number) => Math.round(n * 1e6) / 1e6

export function flowCosts(runs: CostRun[], now: number = Date.now()): Map<string, FlowCost> {
  const children = new Map<string, CostRun[]>()
  for (const run of runs) {
    if (!run.parent) continue
    const held = children.get(run.parent.run)
    if (held) held.push(run)
    else children.set(run.parent.run, [run])
  }
  const whole = (run: CostRun): number => (children.get(run.id) ?? []).reduce((sum, child) => sum + whole(child), run.usage.cost_usd ?? 0)
  const since = new Date(now - COST_DAYS * DAY_MS).toISOString()
  const samples = new Map<string, number[]>()
  for (const run of runs) {
    // By the day it ended: a run can wait for a person longer than it took to spend.
    if (run.status !== "succeeded" || (run.ended_at ?? "") < since) continue
    const held = samples.get(run.flow)
    if (held) held.push(whole(run))
    else samples.set(run.flow, [whole(run)])
  }
  const out = new Map<string, FlowCost>()
  for (const [flow, costs] of samples) {
    if (costs.length < COST_RUNS || !costs.some((c) => c > 0)) continue
    out.set(flow, { runs: costs.length, median_usd: round(percentile(costs, 0.5)!), high_usd: round(percentile(costs, 0.9)!) })
  }
  return out
}

const amount = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : usd(n))

/** `about $0.05 a run, up to $0.12 (18 runs)`. */
export function costText({ runs, median_usd, high_usd }: FlowCost): string {
  const middle = median_usd > 0 && median_usd < 0.01 ? amount(median_usd) : `about ${amount(median_usd)}`
  const high = amount(high_usd) === amount(median_usd) ? "" : `, up to ${amount(high_usd)}`
  return `${middle} a run${high} (${runs} runs)`
}
