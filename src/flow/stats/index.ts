// Statistics of a project's runs, read from the journals.
import { statSync } from "node:fs"
import { journalPath } from "../run/journal.ts"
import { readEvents, runIds } from "../run/read.ts"
import type { StatsPayload } from "../web/contract.ts"
import { computeStats, type StatsQuery } from "./compute.ts"
import { digest, type RunFacts } from "./digest.ts"

export { computeStats, type StatsQuery } from "./compute.ts"

export const DEFAULT_DAYS = 30
export const MAX_DAYS = 3650

const cache = new Map<string, { size: number; mtime: number; facts: RunFacts }>()

/** A journal is read again only when its size or time changed. One that cannot be read is left out. */
export function runFacts(root: string): RunFacts[] {
  const out: RunFacts[] = []
  for (const id of runIds(root)) {
    try {
      const path = journalPath(root, id)
      const { size, mtimeMs: mtime } = statSync(path)
      let hit = cache.get(path)
      if (!hit || hit.size !== size || hit.mtime !== mtime) {
        const facts = digest(readEvents(root, id), id)
        if (!facts) continue
        cache.set(path, hit = { size, mtime, facts })
      }
      out.push(hit.facts)
    } catch { continue }
  }
  return out
}

export const projectStats = (root: string, query: Partial<StatsQuery> = {}): StatsPayload =>
  computeStats(runFacts(root), { days: query.days ?? DEFAULT_DAYS, now: query.now ?? Date.now(), flows: query.flows })
