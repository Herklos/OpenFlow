// What a run of a flow usually costs, said before one is started. Pure.
import { plural } from "../model/format.ts"

/** Over the runs of the last 30 days that succeeded. `high_usd` is what nine of ten stay under. */
export type UsualCost = { runs: number; median_usd: number; high_usd: number }

/** An older engine, or a flow with too little history, says nothing. */
export const costOf = (flow: object | undefined): UsualCost | undefined => (flow as { cost?: UsualCost } | undefined)?.cost

/** Cents matter here: $0.012 is not $0.01. */
export const cents = (usd: number): string => (usd <= 0 ? "$0" : usd < 0.001 ? "under $0.001" : usd < 0.1 ? `$${usd.toFixed(3).replace(/0$/, "")}` : `$${usd.toFixed(2)}`)

/** Short, for a list. A median of nothing says little: then only the dear runs are named. */
export function costText(cost: UsualCost): string {
  if (cost.median_usd <= 0) return `Usually free, at times ${cents(cost.high_usd)}`
  return `Usually ${cents(cost.median_usd)}`
}

/** In full, where a person is about to spend it. */
export function costSentence(cost: UsualCost): string {
  const from = `This is from ${plural(cost.runs, "run")} in the last 30 days.`
  if (cents(cost.high_usd) === cents(cost.median_usd)) return `A run usually costs about ${cents(cost.median_usd)}. ${from}`
  if (cost.median_usd <= 0) return `A run usually costs nothing, and at times ${cents(cost.high_usd)}. ${from}`
  return `A run usually costs about ${cents(cost.median_usd)}, and nine of ten stay under ${cents(cost.high_usd)}. ${from}`
}
