// A gain is one only when its guard holds: each figure against the period before, with the figure that guards it. Pure.
import type { StatsPair, StatsPeriod } from "../web/contract.ts"

/** Fewer runs in either period say nothing. */
export const PAIR_RUNS = 5
/** A guard that fell by less than 2 points still holds. */
const GUARD_SLACK = 0.02
/** A figure that moved by no more than this share of what it was is the same. */
const FIGURE_SLACK = 0.02

const perSuccess = (p: StatsPeriod) => (p.succeeded ? Math.round((p.cost_usd / p.succeeded) * 1e6) / 1e6 : null)

const PAIRS: { figure: StatsPair["figure"]; guard: StatsPair["guard"]; of: (p: StatsPeriod) => number | null; higher?: boolean }[] = [
  { figure: "median_ms", guard: "first_pass_rate", of: (p) => p.median_ms },
  { figure: "cost_per_success_usd", guard: "success_rate", of: perSuccess },
  { figure: "runs", guard: "success_rate", of: (p) => p.runs, higher: true },
]

function verdict(now: number, before: number, fell: boolean, higher: boolean): StatsPair["verdict"] {
  const moved = Math.abs(now - before) > FIGURE_SLACK * before
  if (moved && now > before === higher) return fell ? "not a gain yet" : "better"
  return moved || fell ? "worse" : "same"
}

const fellIn = (guard: StatsPair["guard"], now: StatsPeriod, before: StatsPeriod) => (before[guard] ?? 0) - (now[guard] ?? 1) > GUARD_SLACK - 1e-9

/** Runs that fail end sooner: the time is guarded by the runs that succeed as soon as fewer of them do. */
export function pairsOf(now: StatsPeriod, before: StatsPeriod): StatsPair[] {
  if (now.runs < PAIR_RUNS || before.runs < PAIR_RUNS) return []
  return PAIRS.flatMap(({ figure, guard, of, higher = false }) => {
    const by = figure === "median_ms" && fellIn("success_rate", now, before) ? "success_rate" : guard
    const [a, b, held, was] = [of(now), of(before), now[by], before[by]]
    // Flows that cost nothing have no cost to compare.
    if (a === null || b === null || held === null || was === null || (figure === "cost_per_success_usd" && !a && !b)) return []
    return [{ figure, now: a, before: b, guard: by, guard_now: held, guard_before: was, verdict: verdict(a, b, fellIn(by, now, before), higher) }]
  })
}
