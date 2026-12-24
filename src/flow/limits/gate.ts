// Whether an agent attempt may start under the daily caps: go, wait for running ones, or pause.
import type { Caps } from "./caps.ts"
import { modelKey, type Day, type Entry } from "./ledger.ts"
import { describe, levelsOf, type Counted, type Level } from "./levels.ts"
import { kindOf, providerOf } from "./price.ts"
import { totalOf, type Priced } from "./totals.ts"

export type Attempt = { flows: string[]; node: string; adapter: string; model?: string }
/** What a run was granted by hand: spent already counted per level, and models let through. */
export type Grant = { day: string; cost?: number; at?: Record<string, number>; allow?: string[] }
export type DayPause = { since: string; level: string; model?: string }

export type World = Priced & { caps: Caps; day: Day; entries: Entry[]; running: Attempt[]; grant?: Grant }
export type Verdict = { go: true } | { go: false; wait: true } | { go: false; wait?: false; pause: DayPause; why: string }

export const money = (n: number) => `$${n.toFixed(2)}`

const counted = (world: World, attempt: Attempt): Counted => ({ flows: attempt.flows, provider: providerOf(world.config, attempt.adapter, attempt.model) })

/** Journals before 0.16 granted one total, for everything. */
export function grantOf(grant: Grant | undefined, since: string): Required<Pick<Grant, "at" | "allow">> {
  if (grant?.day !== since) return { at: {}, allow: [] }
  return { at: grant.at ?? (grant.cost === undefined ? {} : { all: grant.cost }), allow: grant.allow ?? [] }
}

/** What an attempt is likely to cost: its node's average today, else its model's. Infinity: paid, and no figure yet. */
function estimate(world: World, attempt: Attempt): number {
  const average = (of: Entry[]) => {
    const known = of.filter((e) => e.cost !== undefined)
    return known.length ? known.reduce((sum, e) => sum + e.cost!, 0) / known.length : undefined
  }
  const own = average(world.entries.filter((e) => e.node === attempt.node && e.flows[0] === attempt.flows[0] && e.model === attempt.model))
  const model = own ?? average(world.entries.filter((e) => e.model === attempt.model && e.adapter === attempt.adapter))
  if (model !== undefined) return model
  const paid = world.entries.some((e) => e.model === attempt.model && e.cost) || kindOf(world.config, attempt.adapter, attempt.model, world.catalog) === "priced"
  return paid ? Infinity : 0
}

export function judge(world: World, attempt: Attempt): Verdict {
  const { caps, day } = world
  const levels = levelsOf(caps, counted(world, attempt)).filter((l): l is Level & { cap: number } => l.cap !== undefined)
  if (!levels.length) return { go: true }
  const grant = grantOf(world.grant, day.since)

  const key = modelKey(attempt.adapter, attempt.model)
  const paidToday = world.entries.some((e) => e.model === attempt.model && e.cost)
  if (caps.unpriced === "ask" && !paidToday && !day.seen.has(key) && !grant.allow.includes(key) && kindOf(world.config, attempt.adapter, attempt.model, world.catalog) === "unknown") {
    return { go: false, pause: { since: day.since, level: "unpriced", model: key }, why: `${key} has no known price, so what it costs cannot be held under ${describe(levels[0]!)}; resume to let it run today (or set limits.unpriced: allow)` }
  }

  let wait = false
  for (const level of levels) {
    const spent = totalOf(caps, level, world.entries, world).spent - (grant.at[level.key] ?? 0)
    // A cent of a cent, so that sums of fractions reach the cap.
    if (spent >= level.cap - 1e-9) {
      return { go: false, pause: { since: day.since, level: level.key }, why: `spent ${money(spent)} today, ${describe(level)} is ${money(level.cap)}; resume to allow as much again, or wait for midnight` }
    }
    const running = world.running.filter((r) => levelsOf(caps, counted(world, r)).some((l) => l.key === level.key))
    if (!running.length) continue
    const coming = running.reduce((sum, r) => sum + estimate(world, r), estimate(world, attempt))
    if (spent + coming > level.cap + 1e-9) wait = true
  }
  return wait ? { go: false, wait: true } : { go: true }
}
