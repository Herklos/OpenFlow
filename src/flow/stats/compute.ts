// The figures, from run facts. Pure. docs/flows/operating.md "Statistics" says how each is computed.
import type { StatsCompared, StatsModel, StatsNode, StatsPayload, StatsPeriod, StatsRow, StatsUsage } from "../web/contract.ts"
import type { AttemptFact, RunFacts } from "./digest.ts"
import { pairsOf } from "./pairs.ts"

export const DAY_MS = 86_400_000

export type StatsQuery = { days: number; now: number; flows?: string[] }

/** Nearest rank: the smallest value with at least that share of values at or below it. */
export function percentile(values: number[], share: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(Math.ceil(share * sorted.length), 1) - 1]!
}

const ratio = (part: number, whole: number) => (whole ? part / whole : null)
const sum = <T>(list: T[], of: (item: T) => number) => list.reduce((total, item) => total + of(item), 0)
const usage = (attempts: AttemptFact[]): StatsUsage => ({
  cost_usd: Math.round(sum(attempts, (a) => a.cost) * 1e6) / 1e6, input_tokens: sum(attempts, (a) => a.input), output_tokens: sum(attempts, (a) => a.output),
})
const spread = (values: number[]) => ({ median_ms: percentile(values, 0.5), p90_ms: percentile(values, 0.9) })
const times = (values: (number | undefined)[]) => values.filter((v): v is number => v !== undefined)

function group<T>(list: T[], key: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const item of list) {
    const k = key(item)
    const held = out.get(k)
    if (held) held.push(item)
    else out.set(k, [item])
  }
  return [...out]
}

/** `runs` are counted; `trees` are those runs and everything their subflows started. */
function row(runs: RunFacts[], trees: RunFacts[], now: number): StatsRow {
  const count = (status: string) => runs.filter((r) => r.status === status).length
  const succeeded = count("succeeded")
  const failed = count("failed")
  const cancelled = count("cancelled")
  const loops = sum(trees, (r) => r.loops)
  const reviewed = trees.filter((r) => r.first_pass !== undefined)
  return {
    runs: runs.length, succeeded, failed, cancelled, active: runs.length - succeeded - failed - cancelled,
    success_rate: ratio(succeeded, succeeded + failed),
    ...spread(times(runs.map((r) => r.duration))),
    waiting_ms: sum(trees, (r) => sum(r.waits, (w) => Math.max((w.to ?? now) - w.from, 0))),
    ...usage(trees.flatMap((r) => r.attempts)),
    loop_rounds: loops,
    reviewed_runs: reviewed.length,
    first_pass_rate: ratio(reviewed.filter((r) => r.first_pass).length, reviewed.length),
  }
}

/** How runs that started other runs are followed down to them. */
function treesOf(all: RunFacts[]): (runs: RunFacts[]) => RunFacts[] {
  const children = new Map(group(all.filter((r) => r.parent), (r) => r.parent!))
  const tree = (run: RunFacts): RunFacts[] => [run, ...(children.get(run.id) ?? []).flatMap(tree)]
  // Selected flows that call each other must not count a child twice.
  return (runs) => [...new Set(runs.flatMap(tree))]
}

const period = ({ runs, succeeded, success_rate, first_pass_rate, median_ms, waiting_ms, cost_usd, loop_rounds }: StatsRow): StatsPeriod =>
  ({ runs, succeeded, success_rate, first_pass_rate, median_ms, waiting_ms, cost_usd, loop_rounds })

/** The figures of these runs and their subflows; undefined when there are none. */
export function periodOf(all: RunFacts[], ids: ReadonlySet<string>, now: number): StatsPeriod | undefined {
  const runs = all.filter((r) => ids.has(r.id))
  return runs.length ? period(row(runs, treesOf(all)(runs), now)) : undefined
}

function compared(now: StatsRow, before: StatsRow | undefined): StatsCompared {
  if (!before) return now
  const pairs = pairsOf(now, before)
  return { ...now, previous: period(before), ...(pairs.length ? { pairs } : {}) }
}

export function computeStats(all: RunFacts[], query: StatsQuery): StatsPayload {
  const unique = treesOf(all)
  const byId = new Map(all.map((r) => [r.id, r]))
  // A child run belongs to the window of the run that started it all.
  const top = (run: RunFacts): RunFacts => (run.parent && byId.has(run.parent) ? top(byId.get(run.parent)!) : run)
  const since = query.now - query.days * DAY_MS
  const windowOf = (from: number, to: number) => {
    const within = all.filter((r) => { const at = top(r).created; return at >= from && at < to })
    const selected = within.filter((r) => (query.flows ? query.flows.includes(r.flow) : !r.parent))
    const everything = unique(selected)
    const rows = new Map(group(query.flows ? selected : everything, (r) => r.flow).map(([flow, runs]) => [flow, row(runs, unique(runs), query.now)]))
    return { everything, rows, total: selected.length ? row(selected, everything, query.now) : undefined, selected }
  }
  const { everything, rows, selected } = windowOf(since, Infinity)
  const before = windowOf(since - query.days * DAY_MS, since)
  const wanted = query.flows ? everything.filter((r) => query.flows!.includes(r.flow)) : everything
  const flows = [...rows]
    .map(([flow, found]) => ({ flow, ...compared(found, before.rows.get(flow)) }))
    .sort((a, b) => a.flow.localeCompare(b.flow))

  const nodes: StatsNode[] = group(wanted.flatMap((r) => Object.entries(r.visits).map(([node, v]) => ({ run: r, node, ...v }))), (x) => `${x.run.flow}\n${x.node}`)
    .map(([key, seen]) => {
      const [flow, node] = key.split("\n") as [string, string]
      const attempts = seen.flatMap((x) => x.run.attempts.filter((a) => a.node === node))
      return {
        flow, node, type: seen.at(-1)!.type, runs: seen.length, visits: sum(seen, (x) => x.visits), attempts: attempts.length,
        failed_attempts: attempts.filter((a) => a.failed).length, ...spread(times(attempts.map((a) => a.ms))),
        waiting_ms: sum(seen, (x) => sum(x.run.waits.filter((w) => w.node === node), (w) => Math.max((w.to ?? query.now) - w.from, 0))),
        ...usage(attempts),
      }
    })
    .sort((a, b) => a.flow.localeCompare(b.flow) || a.node.localeCompare(b.node))

  const models: StatsModel[] = group(everything.flatMap((r) => r.attempts).filter((a) => a.model !== undefined), (a) => a.model!)
    .map(([model, attempts]) => ({
      model, attempts: attempts.length, failed_attempts: attempts.filter((a) => a.failed).length,
      ...spread(times(attempts.map((a) => a.ms))), ...usage(attempts),
    }))
    .sort((a, b) => b.cost_usd - a.cost_usd || a.model.localeCompare(b.model))

  return { days: query.days, since: new Date(since).toISOString(), total: compared(row(selected, everything, query.now), before.total), flows, nodes, models }
}
