// An attempt a cap stopped is not a failure: its unit goes on when the run is resumed.
import type { Unit } from "../fold.ts"

export function foldStopped(unit: Unit, data: { status: string; error?: { code: string }; session?: string; doing?: string }) {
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
