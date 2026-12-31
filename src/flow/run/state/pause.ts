// What a pause and a resume leave in the fold: why the run stands still, and from where each limit counts afterwards.
import type { FlowEvent } from "../../types.ts"
import type { Fold } from "../fold.ts"

/** Set while the limit of a chain holds the run. `from`: where that limit counted from then. */
export type ChainPause = { from: number }

export function foldPause(fold: Fold, event: FlowEvent) {
  const d = event.data as any
  const { run } = fold
  fold.paused = event.type === "run_paused"
  if (fold.paused) {
    fold.pausedAt = event.ts
    fold.dayPause = d.day
    fold.chainPause = d.chain
    // Journals before 0.15 give no reason: their state keeps no `pause`.
    if (d.reason) run.pause = { reason: d.reason, ...(d.message ? { message: d.message } : {}), ...(d.providers ? { providers: d.providers } : {}) }
    return
  }
  fold.dayPause = undefined
  fold.chainPause = undefined
  delete run.pause
  if (d.spent) fold.baseline = d.spent
  if (d.day) fold.day = d.day
  if (d.chain) fold.chainFrom = d.chain.from
}
