// A cap that is passed while an agent works: the run pauses, the attempt is stopped, and the journal says why.
import { cachedCatalog } from "../../catalog/cache.ts"
import { readCaps } from "../../limits/caps.ts"
import { grantOf, money } from "../../limits/gate.ts"
import { describe, levelsOf, type Level } from "../../limits/levels.ts"
import { providerOf } from "../../limits/price.ts"
import { choose, type Gauge, type Over } from "../../limits/stop.ts"
import { totalOf } from "../../limits/totals.ts"
import { CHAIN_RESUME, chainWhy, type Budgets, type PausedBy } from "../budget.ts"
import { resumes } from "../../def/config.ts"
import { jobKey, type Live } from "../live.ts"
import { fail } from "../exec/outcome.ts"
import { chainOf as rootOf } from "./chains.ts"
import { working, type Seen, type Working } from "./working.ts"

export type StopHost = Seen & {
  children(id: string): Live[]
  emit(live: Live, type: string, data: Record<string, unknown>): void
}

type Cap = Gauge<Working> & PausedBy

function gauges(host: StopHost, budgets: Budgets, all: Working[]): Cap[] {
  const out: Cap[] = []
  const config = host.config()
  const flat = (spent: number) => () => spent
  const tokens = (total: number, figure: number, what: string) => `used ${total} tokens, ${what} is ${figure}`
  const costs = (total: number, figure: number, what: string) => `spent ${money(total)}, ${what} is ${money(figure)}`

  for (const w of all) {
    const figure = w.node.max_cost_usd
    if (figure !== undefined) out.push({ measure: "cost", figure, members: [w], spent: flat(0), why: (t) => costs(t, figure, `max_cost_usd of ${w.live.fold.run.flow}.${w.node.id}`) })
  }

  for (const live of new Set(all.flatMap((w) => w.chain))) {
    const { def } = live.fold.run
    const top = !live.fold.run.parent
    const figures = [
      { what: `the budget of ${def.name}`, cost: def.budget?.cost_usd, tokens: def.budget?.tokens },
      { what: "the run limit", cost: top ? config.limits?.run_cost_usd : undefined, tokens: top ? config.limits?.run_tokens : undefined },
    ]
    if (!figures.some((f) => f.cost !== undefined || f.tokens !== undefined)) continue
    const spent = budgets.since(live)
    const members = all.filter((w) => w.chain.includes(live))
    for (const f of figures) {
      if (f.cost !== undefined) out.push({ measure: "cost", figure: f.cost, members, spent: flat(spent.cost), why: (t) => costs(t, f.cost!, f.what) })
      if (f.tokens !== undefined) out.push({ measure: "tokens", figure: f.tokens, members, spent: flat(spent.tokens), why: (t) => tokens(t, f.tokens!, f.what) })
    }
  }

  const limit = config.limits?.chain_cost_usd
  if (limit !== undefined) {
    for (const [root, members] of Map.groupBy(all, (w) => rootOf(w.chain.at(-1)!.fold.run))) {
      const { spent, from } = budgets.chain(members[0]!.live)
      out.push({ measure: "cost", figure: limit, members, chain: { from }, spent: flat(spent), why: (t) => chainWhy(root, t, limit) })
    }
  }

  const caps = readCaps(host.root, config)
  const levels = new Map<string, { level: Level & { cap: number }; members: Working[] }>()
  for (const w of all) {
    for (const level of levelsOf(caps, counted(host, w))) {
      if (level.cap === undefined) continue
      const found = levels.get(level.key) ?? { level: level as Level & { cap: number }, members: [] }
      found.members.push(w)
      levels.set(level.key, found)
    }
  }
  if (!levels.size) return out
  const { day, entries } = budgets.today()
  for (const { level, members } of levels.values()) {
    const total = totalOf(caps, level, entries, { config, catalog: cachedCatalog(host.root) }).spent
    out.push({
      measure: "cost", figure: level.cap, members, day: { since: day, level: level.key },
      spent: (w) => total - (grantOf(w.chain.at(-1)!.fold.day, day).at[level.key] ?? 0),
      why: (t) => `spent ${money(t)} today, ${describe(level)} is ${money(level.cap)}`,
    })
  }
  return out
}

/** Whose money the attempt is, for the daily caps. */
export const counted = (host: Seen, w: Working) => ({
  flows: w.chain.map((l) => l.fold.run.flow),
  provider: providerOf(host.config(), w.node.provider, w.unit.attempt?.model),
})

function nameOf(w: Working): string {
  const { def, parent } = w.live.fold.run
  const item = w.at.index === undefined ? "" : `[${w.at.index}]`
  return `${parent ? `${def.name}.` : ""}${w.node.id}${item}`
}

function message(host: Seen, over: Over<Working>[]): string {
  const stopped = over.map(({ worker, why }) => `${why}: stopped ${nameOf(worker)}${worker.used?.doing ? `, which was at "${worker.used.doing}"` : ""}`)
  const notes = over.flatMap(({ worker }) => [
    ...(worker.used?.session && resumes(host.config(), worker.node.provider) ? [] : [`${nameOf(worker)} will start again from the beginning: ${worker.node.provider} cannot continue its session`]),
    ...(worker.unit.sent ? [`${nameOf(worker)} had sent a write, so resume asks before it is made again`] : []),
  ])
  const day = over.some((o) => (o.gauge as Cap).day), chain = over.some((o) => (o.gauge as Cap).chain)
  const before = Math.max(0, ...over.map(({ worker: w }) => w.live.fold.run.nodes[w.node.id]!.attempts.filter((a) => a.error?.code === "over_budget").length))
  if (before) notes.push(`it was stopped here ${before === 1 ? "once" : `${before} times`} before: a higher cap needs fewer stops`)
  return [...stopped, ...notes, `${chain ? CHAIN_RESUME : "resume to allow as much again"}${day ? ", or wait for midnight" : ""}`].join("; ")
}

/** Stops what has to be stopped by now. An attempt no job works on, after a crash, is ended here. */
export function stopOver(host: StopHost, budgets: Budgets): boolean {
  const over = choose(gauges(host, budgets, working(host)))
  if (!over.length) return false
  for (const top of new Set(over.map((o) => o.worker.chain.at(-1)!))) {
    const mine = over.filter((o) => o.worker.chain.at(-1) === top)
    const day = mine.map((o) => (o.gauge as Cap).day).find(Boolean)
    const chain = mine.map((o) => (o.gauge as Cap).chain).find(Boolean)
    pause(host, top, message(host, mine), { ...(day ? { day } : {}), ...(chain ? { chain } : {}) })
  }
  // The pause is journaled before anything is stopped: a host that dies here finds the run paused.
  for (const { worker, why } of over) {
    const { live, at, used } = worker
    const job = live.jobs.get(jobKey(at))
    if (job) {
      job.stop = { why, doing: used?.doing }
      job.controller.abort()
    } else host.emit(live, "attempt_finished", { ...at, ...fail("over_budget", why, false), usage: used?.usage, model: used?.model, session: used?.session, doing: used?.doing })
  }
  return true
}

/** A pause that would lift by itself is taken over; one a person asked for stays theirs. */
function pause(host: StopHost, live: Live, text: string, by: PausedBy) {
  if (!live.fold.paused || live.fold.run.pause?.reason === "provider") host.emit(live, "run_paused", { reason: "budget", message: text, ...by })
  for (const child of host.children(live.id)) pause(host, child, text, by)
}

