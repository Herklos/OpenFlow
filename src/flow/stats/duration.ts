// How long a run of a flow usually takes: the runs that succeeded lately, without the time a question to a person was open.
import type { FlowDuration } from "../web/contract.ts"
import { DAY_MS, percentile } from "./compute.ts"
import { COST_DAYS, COST_RUNS, type CostRun } from "./cost.ts"
import type { RunFacts } from "./digest.ts"
import { factsOf } from "./index.ts"

/** How long the questions of these runs were open between `from` and `to`; two open at once count once. */
function open(runs: RunFacts[], from: number, to: number): number {
  const waits = runs.flatMap((r) => r.waits).map((w) => [Math.max(w.from, from), Math.min(w.to ?? to, to)] as const).sort((a, b) => a[0] - b[0])
  let total = 0
  let done = from
  for (const [start, end] of waits) {
    if (end <= done) continue
    total += end - Math.max(start, done)
    done = end
  }
  return total
}

/** `facts` gives what one journal says. Only the journals of the runs that count, and of their subflows, are asked for. */
export function durationsOf(runs: CostRun[], facts: (id: string) => RunFacts | undefined, now: number = Date.now()): Map<string, FlowDuration> {
  const children = new Map<string, CostRun[]>()
  for (const run of runs) {
    if (!run.parent) continue
    const held = children.get(run.parent.run)
    if (held) held.push(run)
    else children.set(run.parent.run, [run])
  }
  const tree = (run: CostRun): CostRun[] => [run, ...(children.get(run.id) ?? []).flatMap(tree)]
  const since = new Date(now - COST_DAYS * DAY_MS).toISOString()
  const recent = runs.filter((r) => r.status === "succeeded" && (r.ended_at ?? "") >= since)
  const counts = new Map<string, number>()
  for (const { flow } of recent) counts.set(flow, (counts.get(flow) ?? 0) + 1)
  const samples = new Map<string, number[]>()
  for (const run of recent) {
    if (counts.get(run.flow)! < COST_RUNS) continue
    const own = facts(run.id)
    if (own?.ended === undefined || own.duration === undefined) continue
    const below = tree(run).slice(1).flatMap((r) => facts(r.id) ?? [])
    const took = own.duration - open([own, ...below], own.ended - own.duration, own.ended)
    const held = samples.get(run.flow)
    if (held) held.push(took)
    else samples.set(run.flow, [took])
  }
  return new Map([...samples].filter(([, took]) => took.length >= COST_RUNS)
    .map(([flow, took]) => [flow, { runs: took.length, median_ms: percentile(took, 0.5)!, high_ms: percentile(took, 0.9)! }]))
}

export const flowDurations = (root: string, runs: CostRun[]) => durationsOf(runs, (id) => factsOf(root, id))

export function timeWords(ms: number): string {
  if (ms < 1000) return "under 1s"
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return s < 86_400 ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 86_400)}d ${Math.floor(s / 3600) % 24}h`
}

/** `takes about 4m 10s, up to 9m 2s (18 runs)`. */
export function durationText({ runs, median_ms, high_ms }: FlowDuration): string {
  const middle = median_ms < 1000 ? timeWords(median_ms) : `about ${timeWords(median_ms)}`
  const high = timeWords(high_ms) === timeWords(median_ms) ? "" : `, up to ${timeWords(high_ms)}`
  return `takes ${middle}${high} (${runs} runs)`
}
