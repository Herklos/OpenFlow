// An attempt a cap stopped, or a stop of the host cut, is not a failure: its unit goes on when the run is resumed.
import type { Unit } from "../fold.ts"

export function foldStopped(unit: Unit, data: { status: string; error?: { code: string }; session?: string; doing?: string }) {
  delete unit.cuts
  if (data.status !== "failed" || data.error?.code !== "over_budget") {
    delete unit.stopped
    return
  }
  unit.failures--
  unit.error = undefined
  // A write that had left is not made again by itself: a person is asked first.
  unit.state = unit.sent ? "interrupted" : "approved"
  unit.stopped = { session: data.session ?? unit.stopped?.session, doing: data.doing }
}

/** The host died under it. The next attempt goes on in its session where there is one, and is told that there was an earlier one. */
export function foldCut(unit: Unit, data: { session?: string; doing?: string }) {
  unit.request = undefined
  unit.state = "interrupted"
  unit.cuts = (unit.cuts ?? 0) + 1
  unit.stopped = { cut: true, session: data.session ?? unit.stopped?.session, doing: data.doing }
}
