// `one_at_a_time`: of the runs of one flow with the same value, one goes on and the others wait for it.
import type { RunState } from "../../types.ts"
import { TERMINAL, type Fold } from "../fold.ts"

type Lives = ReadonlyMap<string, { id: string; fold: Fold }>

/** A run never waits for one that waits for it: its own parents. */
function family(lives: Lives, run: Pick<RunState, "parent">): Set<string> {
  const out = new Set<string>()
  for (let parent = run.parent; parent && !out.has(parent.run); parent = lives.get(parent.run)?.fold.run.parent) out.add(parent.run)
  return out
}

/** A subflow goes before a run of its own: its parent is already at work and may hold a place. */
const order = (run: RunState) => `${run.parent ? 0 : 1} ${run.created_at} ${run.id}`

/** The run this one, not started yet, has to wait for. */
export function holderOf(lives: Lives, run: RunState): string | undefined {
  if (!run.queue) return
  const own = family(lives, run)
  let first: RunState | undefined
  for (const { id, fold } of lives.values()) {
    const other = fold.run
    if (id === run.id || own.has(id) || other.flow !== run.flow || other.queue?.key !== run.queue.key || TERMINAL.has(other.status)) continue
    if (fold.started) return id
    if (!fold.paused && order(other) < order(run) && (!first || order(other) < order(first))) first = other
  }
  return first?.id
}

/** With `else: skip`: the run that keeps a new one of this flow and value from being started. */
export function busyWith(lives: Lives, flow: string, queue: RunState["queue"], parent?: RunState["parent"]): string | undefined {
  if (queue?.else !== "skip") return
  const own = family(lives, { parent })
  for (const { id, fold } of lives.values()) {
    if (!own.has(id) && fold.run.flow === flow && fold.run.queue?.key === queue.key && !TERMINAL.has(fold.run.status)) return id
  }
}
