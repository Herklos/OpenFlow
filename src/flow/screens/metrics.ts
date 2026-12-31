import { periodOf, runFacts } from "../stats/index.ts"
import { PAIR_RUNS, pairsOf } from "../stats/pairs.ts"
import { currentZone, wallOf } from "../time/zone.ts"
import type { Screen } from "../types.ts"
import type { MetricFigures, RunSummary, StatsPeriod } from "../web/contract.ts"
import { cardRuns, duration, type ScreenData } from "./data.ts"

const round = (value: number) => Math.round(value * 1e6) / 1e6

export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
}

export function figures(data: ScreenData, runs: RunSummary[]): MetricFigures {
  const count = (status: string) => runs.filter((run) => run.status === status).length
  const succeeded = count("succeeded")
  const failed = count("failed")
  return {
    total: runs.length, succeeded, failed, cancelled: count("cancelled"),
    // A cancelled run says nothing about the flow.
    success_rate: succeeded + failed ? succeeded / (succeeded + failed) : null,
    median_duration_ms: median(runs.flatMap((run) => (run.ended_at ? duration(data, run) ?? [] : []))),
    cost_usd: round(runs.reduce((sum, run) => sum + (run.usage_total.cost_usd ?? 0), 0)),
  }
}

/** The day, `YYYY-MM-DD`, in the zone of what is read. */
export const dayOf = (time: number) => {
  const { y, m, d } = wallOf(new Date(time), currentZone())
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

/** These runs against those of the period before, paired as `openflow stats` does; the median is the one the screen shows. */
function compare(data: ScreenData, facts: () => ReturnType<typeof runFacts>, now: RunSummary[], before: RunSummary[]) {
  if (now.length < PAIR_RUNS || before.length < PAIR_RUNS) return {}
  const period = (runs: RunSummary[]): StatsPeriod | undefined => {
    const found = periodOf(facts(), new Set(runs.map((run) => run.id)), data.now)
    return found && { ...found, median_ms: figures(data, runs).median_duration_ms }
  }
  const [a, b] = [period(now), period(before)]
  const pairs = a && b ? pairsOf(a, b) : []
  return pairs.length ? { pairs } : {}
}

/** Runs created on the last `days` local days, today included. */
export function metrics(data: ScreenData, screen: Screen & { type: "metrics" }, scope: ReadonlySet<string>) {
  const today = Date.parse(`${dayOf(data.now)}T12:00:00Z`)
  const daysBack = (back: number) => Array.from({ length: screen.days }, (_, i) => new Date(today - (back + screen.days - 1 - i) * 86_400_000).toISOString().slice(0, 10))
  const days = daysBack(0)
  const cards = cardRuns(data, scope)
  const inDays = (list: string[]) => { const wanted = new Set(list); return cards.filter((run) => wanted.has(dayOf(Date.parse(run.created_at)))) }
  const runs = inDays(days)
  const before = inDays(daysBack(screen.days))
  let read: ReturnType<typeof runFacts> | undefined
  const facts = () => (read ??= runFacts(data.root))
  const per_day = days.map((day) => {
    const { total, succeeded, failed, cost_usd } = figures(data, runs.filter((run) => dayOf(Date.parse(run.created_at)) === day))
    return { day, total, succeeded, failed, cost_usd }
  })
  const by_flow = [...new Set(runs.map((run) => run.flow))].sort().map((flow) => {
    const own = runs.filter((run) => run.flow === flow)
    return { flow, ...figures(data, own), ...compare(data, facts, own, before.filter((run) => run.flow === flow)) }
  })
  return { type: "metrics" as const, days: screen.days, ...figures(data, runs), ...compare(data, facts, runs, before), per_day, by_flow }
}
