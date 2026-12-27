// `forget --cancel`, inside the engine: end the runs that hold the person, then forget. Nothing is taken while an
// attempt may still write into the folder of a run, so the stopped work is waited for.
import type { GestureHost, Applied } from "../run/gestures.ts"
import { finishRun } from "../run/act.ts"
import { TERMINAL } from "../run/fold.ts"
import { readRun, runIds } from "../run/read.ts"
import type { Gesture } from "../types.ts"
import { applyForget, refusedForget, toCancel } from "./forget.ts"

type Forget = Extract<Gesture, { type: "forget" }>

/** `settle` stops the work that the journals no longer count and lets the engine act on what has ended. */
export async function cancelAndForget(host: GestureHost, gesture: Forget, settle: () => void): Promise<Applied> {
  const { root, killGraceMs } = host.options
  let targets: string[]
  try { targets = toCancel(root, gesture.id, gesture.plan, gesture.linked) } catch (error) { return refusedForget(error) }
  const open = runIds(root).flatMap((id) => {
    try {
      const run = readRun(root, id)
      return run && !TERMINAL.has(run.status) ? [{ id, parent: run.parent?.run }] : []
    } catch { return [] }
  })
  const tree = new Set(targets)
  for (let size = -1; size !== tree.size; ) {
    size = tree.size
    for (const { id, parent } of open) if (parent && tree.has(parent)) tree.add(id)
  }
  const stopping = open.filter((run) => tree.has(run.id)).flatMap((run) => [...(host.reopen(run.id)?.jobs.values() ?? [])].map((job) => job.done))
  for (const id of targets) {
    const live = host.live(id)
    if (live && !TERMINAL.has(live.fold.run.status)) finishRun(host, live, "cancelled", { code: "cancelled", message: `cancelled to forget ${gesture.id}` })
  }
  settle()
  let limit: NodeJS.Timeout | undefined
  await Promise.race([Promise.allSettled(stopping), new Promise((r) => { limit = setTimeout(r, (killGraceMs ?? 2000) + 3000) })])
  clearTimeout(limit)
  return applyForget(root, gesture.id, host.now(), { cases: gesture.cases, linked: gesture.linked })
}
