// The levels that have spent the part of their cap that is worth a warning. It holds nothing back.
import { cachedCatalog } from "../catalog/cache.ts"
import type { FlowsConfig } from "../types.ts"
import { anyCap, readCaps } from "./caps.ts"
import { pastRuns } from "./history.ts"
import { midnight } from "./ledger.ts"
import { concerns, keyOf, type LevelKind } from "./levels.ts"
import { spentSince } from "./spent.ts"
import { totalOf } from "./totals.ts"

export const WARN_AT = 0.8

export type Near = { level: LevelKind; name: string; key: string; day_cost_usd: number; spent_usd: number }

/** Of today. `flows` limits it to what concerns someone who hears of these flows only. */
export function nearCaps(root: string, config: FlowsConfig, now: Date): (flows?: string[]) => Near[] {
  const warnAt = config.limits?.warn_at ?? WARN_AT
  const caps = readCaps(root, config)
  if (!warnAt || !anyCap(caps)) return () => []
  const since = midnight(now)
  const entries = [...pastRuns(root, since).flatMap((r) => r.entries.filter((e) => e.ts! >= since)), ...spentSince(root, since)]
  const priced = { config, catalog: cachedCatalog(root) }
  const levels: { kind: LevelKind; name: string; cap?: number }[] = [
    { kind: "all", name: "", cap: caps.day },
    ...Object.entries(caps.providers).map(([name, cap]) => ({ kind: "provider" as const, name, cap })),
    ...caps.domains.map((d) => ({ kind: "domain" as const, name: d.name, cap: d.cap })),
    ...Object.entries(caps.flows).map(([name, cap]) => ({ kind: "flow" as const, name, cap })),
  ]
  const near = levels.flatMap(({ kind, name, cap }): Near[] => {
    if (cap === undefined) return []
    const { spent } = totalOf(caps, { kind, name }, entries, priced)
    // A cent of a cent, so that sums of fractions reach the part.
    return spent >= cap * warnAt - 1e-9 ? [{ level: kind, name, key: keyOf(kind, name), day_cost_usd: cap, spent_usd: Math.round(spent * 1e6) / 1e6 }] : []
  })
  return (flows) => near.filter((n) => concerns(caps, { kind: n.level, name: n.name }, flows))
}
