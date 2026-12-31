// Statistics of a project's runs, read from the journals.
import { statSync } from "node:fs"
import { journalPath } from "../run/journal.ts"
import { readEvents, runIds } from "../run/read.ts"
import type { StatsPayload } from "../web/contract.ts"
import { computeStats, type StatsQuery } from "./compute.ts"
import { digest, type RunFacts } from "./digest.ts"

export { computeStats, periodOf, type StatsQuery } from "./compute.ts"

export const DEFAULT_DAYS = 30
export const MAX_DAYS = 3650

const cache = new Map<string, { size: number; mtime: number; facts: RunFacts }>()

/** A journal is read again only when its size or time changed. Undefined when it cannot be read. */
export function factsOf(root: string, id: string): RunFacts | undefined {
  try {
    const path = journalPath(root, id)
    const { size, mtimeMs: mtime } = statSync(path)
    const hit = cache.get(path)
    if (hit && hit.size === size && hit.mtime === mtime) return hit.facts
    const facts = digest(readEvents(root, id), id)
    if (facts) cache.set(path, { size, mtime, facts })
    return facts
  } catch { return undefined }
}

export const runFacts = (root: string): RunFacts[] => runIds(root).flatMap((id) => factsOf(root, id) ?? [])

export const projectStats = (root: string, query: Partial<StatsQuery> = {}): StatsPayload =>
  computeStats(runFacts(root), { days: query.days ?? DEFAULT_DAYS, now: query.now ?? Date.now(), flows: query.flows })
