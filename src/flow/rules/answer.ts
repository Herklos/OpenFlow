// Lets a rule answer one waiting question of a run. Only questions of a `human` node: never an interrupted or a tool request.
import type { Live } from "../run/live.ts"
import { TERMINAL, type Fold } from "../run/fold.ts"
import type { Applied } from "../run/gestures.ts"
import type { Gesture } from "../types.ts"

/** A rule's answer to a waiting question. `refused` takes why the engine would not take it. */
export type Answerer = (fold: Fold, node: string, index?: number) => { choice: string; rule: string; refused: (why: string) => void } | undefined

export function answerWaiting(live: Live, answer: Answerer, decide: (gesture: Gesture) => Applied): boolean {
  if (live.fold.paused || TERMINAL.has(live.fold.run.status)) return false
  for (const node of live.fold.run.def.nodes) {
    if (node.type !== "human") continue
    const meta = live.fold.nodes[node.id]!
    for (const unit of meta.active ? Object.values(meta.units) : []) {
      if (unit.request?.kind !== "human") continue
      const found = answer(live.fold, node.id, unit.index)
      if (!found) continue
      const result = decide({ type: "decide", run: live.id, node: node.id, index: unit.index, choice: found.choice, by: "rule", rule: found.rule })
      if (result.ok) return true
      found.refused(result.message)
    }
  }
  return false
}
