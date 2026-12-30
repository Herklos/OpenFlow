// What the scheduler is told about the host, and what waits for a person, both read from the runs it holds.
import type { NeedItem } from "../../web/contract.ts"
import { TERMINAL, unitKey } from "../fold.ts"
import type { Live } from "../live.ts"
import { executes } from "../scheduler.ts"

type Slots = { activeRuns: number; executing: number; executingHere: number }

/** Counted when the scheduler asks, and once: most steps start nothing, and a list may have called a thousand runs. */
export function slotsOf(runs: Iterable<Live>, live: Live): Readonly<Slots> {
  let counted: Slots | undefined
  const slots = () => (counted ??= countSlots(runs, live))
  return { get activeRuns() { return slots().activeRuns }, get executing() { return slots().executing }, get executingHere() { return slots().executingHere } }
}

/** Runs holding a run slot, and script and agent attempts running now, everywhere and in `live`. */
function countSlots(runs: Iterable<Live>, live: Live): Slots {
  let activeRuns = 0
  let executing = 0
  let executingHere = 0
  for (const other of runs) {
    const { fold } = other
    // A run that only waits, or is paused, holds no slot. One that moves again may go over max_runs for a while.
    if (!fold.run.parent && fold.run.status === "running") activeRuns++
    for (const node of fold.run.def.nodes) {
      const meta = fold.nodes[node.id]!
      if (!meta.active || !executes(node)) continue
      const n = Object.values(meta.units).filter((u) => u.state === "running" && !u.request).length
      executing += n
      if (other === live) executingHere += n
    }
  }
  return { activeRuns, executing, executingHere }
}

/** A child run whose parent has ended, or moved on to another attempt, is cancelled. */
export function orphaned(live: Live, held: (id: string) => Live | undefined): boolean {
  const parent = live.fold.run.parent
  if (!parent || TERMINAL.has(live.fold.run.status)) return false
  const above = held(parent.run)
  if (!above || TERMINAL.has(above.fold.run.status)) return true
  const meta = above.fold.nodes[parent.node]
  return !meta?.active || meta.units[unitKey(parent.index)]?.child !== live.id
}

export function needsOf(runs: Iterable<Live>): NeedItem[] {
  const out: NeedItem[] = []
  for (const { id, fold } of runs) {
    if (TERMINAL.has(fold.run.status)) continue
    for (const node of fold.run.def.nodes) {
      for (const unit of Object.values(fold.nodes[node.id]!.units)) {
        if (!unit.request) continue
        out.push({ run: id, flow: fold.run.flow, title: fold.run.title, node: node.id, node_title: node.title, index: unit.request.picking ? undefined : unit.index, request: structuredClone(unit.request) })
      }
    }
  }
  return out.sort((a, b) => a.request.since.localeCompare(b.request.since))
}
