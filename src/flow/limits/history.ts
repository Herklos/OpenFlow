// What earlier runs spent and when they ended, from the journals. Each journal is read again only when it changed.
import { statSync } from "node:fs"
import { hydrate, journalPath } from "../run/journal.ts"
import { readEvents, runIds } from "../run/read.ts"
import type { FlowEvent } from "../types.ts"
import { Ledger, type Entry } from "./ledger.ts"

export type PastRun = { id: string; flow: string; parent?: string; /** Absent while it has not ended. */ status?: string; ended?: string; entries: Entry[] }

const held = new Map<string, { sig: string; run: PastRun }>()

function past(root: string, id: string, events: FlowEvent[], ledger: Ledger): PastRun | undefined {
  if (events[0]?.type !== "run_created") return
  const first = hydrate(root, id, events[0]).data as { flow: string; parent?: { run: string } }
  const run: PastRun = { id, flow: first.flow, parent: first.parent?.run, entries: ledger.runEntries(id, events) }
  for (const event of events) {
    if (event.type === "run_finished") {
      run.status = String(event.data.status)
      run.ended = event.ts
    } else if (event.type === "run_retried") {
      delete run.status
      delete run.ended
    }
  }
  return run
}

/** The runs whose journal was written since `since`. One that cannot be read is left out. */
export function pastRuns(root: string, since: string): PastRun[] {
  const ledger = new Ledger(root)
  const out: PastRun[] = []
  for (const id of runIds(root)) {
    try {
      const path = journalPath(root, id)
      const stat = statSync(path)
      if (stat.mtime.toISOString() < since) continue
      const sig = `${stat.mtimeMs}:${stat.size}`
      let hit = held.get(path)
      if (hit?.sig !== sig) {
        const run = past(root, id, readEvents(root, id), ledger)
        if (!run) continue
        held.set(path, (hit = { sig, run }))
      }
      out.push(hit.run)
    } catch { continue }
  }
  return out
}
