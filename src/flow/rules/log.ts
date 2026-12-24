// What rules answered, from the journals: the only count there is, so a daily limit holds across restarts.
import { statSync } from "node:fs"
import { journalPath } from "../run/journal.ts"
import { readEvents, runIds } from "../run/read.ts"

export type Answered = { at: string; run: string; flow: string; node: string; index?: number; visit: number; choice: string; rule: string }

const cache = new Map<string, { signature: string; answers: Answered[] }>()

function ofRun(root: string, id: string): Answered[] {
  const path = journalPath(root, id)
  const stat = statSync(path)
  const signature = `${stat.size}:${stat.mtimeMs}`
  const hit = cache.get(path)
  if (hit?.signature === signature) return hit.answers
  const events = readEvents(root, id)
  const flow = String(events[0]?.data.flow ?? "")
  const answers = events.flatMap((e) => {
    if (e.type !== "node_decided" || typeof e.data.rule !== "string") return []
    const { node, index, visit, choice, rule } = e.data as { node: string; index?: number; visit: number; choice: string; rule: string }
    return [{ at: e.ts, run: id, flow, node, ...(index === undefined ? {} : { index }), visit, choice, rule }]
  })
  cache.set(path, { signature, answers })
  return answers
}

/** Oldest first. A journal that cannot be read is left out. */
export function answeredByRules(root: string, since?: string): Answered[] {
  return runIds(root).flatMap((id) => {
    try { return ofRun(root, id) } catch { return [] }
  }).filter((a) => since === undefined || a.at >= since).sort((a, b) => a.at.localeCompare(b.at))
}

export function midnight(now: Date): string {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.toISOString()
}

export function countToday(root: string, now: Date): Map<string, number> {
  const counts = new Map<string, number>()
  for (const a of answeredByRules(root, midnight(now))) counts.set(a.rule, (counts.get(a.rule) ?? 0) + 1)
  return counts
}
