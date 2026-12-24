// Spent and unknown per level, over the entries of a day.
import type { Catalog } from "../catalog/types.ts"
import type { FlowsConfig } from "../types.ts"
import type { Caps } from "./caps.ts"
import type { Entry } from "./ledger.ts"
import { counts, type LevelKind } from "./levels.ts"
import { kindOf, providerOf } from "./price.ts"

export type Total = { spent: number; /** Attempts whose cost is not known: `spent` leaves them out. */ unknown: number }
export type Priced = { config: FlowsConfig; catalog?: Catalog }

export function totalOf(caps: Caps, at: { kind: LevelKind; name: string }, entries: Entry[], { config, catalog }: Priced): Total {
  const total: Total = { spent: 0, unknown: 0 }
  for (const entry of entries) {
    if (!counts(caps, at, { flows: entry.flows, provider: providerOf(config, entry.adapter, entry.model) })) continue
    total.spent += entry.cost ?? 0
    if (entry.cost === undefined || (!entry.cost && kindOf(config, entry.adapter, entry.model, catalog) === "unknown")) total.unknown++
  }
  return total
}
