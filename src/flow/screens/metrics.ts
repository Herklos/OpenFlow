import type { Screen } from "../types.ts"
import type { MetricFigures, RunSummary } from "../web/contract.ts"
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

/** The local day, `YYYY-MM-DD`. */
export const dayOf = (time: number) => {
  const date = new Date(time)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** Runs created on the last `days` local days, today included. */
export function metrics(data: ScreenData, screen: Screen & { type: "metrics" }, scope: ReadonlySet<string>) {
  const today = new Date(data.now)
  const days = Array.from({ length: screen.days }, (_, i) => dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (screen.days - 1 - i), 12).getTime()))
  const wanted = new Set(days)
  const runs = cardRuns(data, scope).filter((run) => wanted.has(dayOf(Date.parse(run.created_at))))
  const per_day = days.map((day) => {
    const { total, succeeded, failed, cost_usd } = figures(data, runs.filter((run) => dayOf(Date.parse(run.created_at)) === day))
    return { day, total, succeeded, failed, cost_usd }
  })
  const by_flow = [...new Set(runs.map((run) => run.flow))].sort().map((flow) => ({ flow, ...figures(data, runs.filter((run) => run.flow === flow)) }))
  return { type: "metrics" as const, days: screen.days, ...figures(data, runs), per_day, by_flow }
}
