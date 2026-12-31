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

export function pairsOf(now: StatsPeriod, before: StatsPeriod): StatsPair[] {
  if (now.runs < PAIR_RUNS || before.runs < PAIR_RUNS) return []
  return PAIRS.flatMap(({ figure, guard, of, higher = false }) => {
    const [a, b, held, was] = [of(now), of(before), now[guard], before[guard]]
    // Flows that cost nothing have no cost to compare.
    if (a === null || b === null || held === null || was === null || (figure === "cost_per_success_usd" && !a && !b)) return []
    return [{ figure, now: a, before: b, guard, guard_now: held, guard_before: was, verdict: verdict(a, b, was - held > GUARD_SLACK - 1e-9, higher) }]
  })
}
