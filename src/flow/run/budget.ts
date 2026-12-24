// Budgets, checked before an agent attempt starts. Usage is read from the journals; nothing here is state of a run.
import { statSync } from "node:fs"
import type { FlowEvent, FlowsConfig, Usage } from "../types.ts"
import { foldAll, TERMINAL, type Fold } from "./fold.ts"
import { journalPath } from "./journal.ts"
import type { Live } from "./live.ts"
import { readEvents, runIds } from "./read.ts"

export type BudgetHost = {
  root: string
  config(): FlowsConfig
  now(): Date
  live(id: string): Live | undefined
  children(id: string): Live[]
  emit(live: Live, type: string, data: Record<string, unknown>): void
}

type Spent = { cost: number; tokens: number }
type DayRun = { cost: number; counted: boolean }

const spentOf = (u: Usage): Spent => ({ cost: u.cost_usd ?? 0, tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) })
const plus = (a: Spent, b: Spent): Spent => ({ cost: a.cost + b.cost, tokens: a.tokens + b.tokens })
const usageOf = (s: Spent): Usage => ({ cost_usd: s.cost, input_tokens: s.tokens })
const money = (n: number) => `$${n.toFixed(2)}`

function midnight(now: Date): string {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.toISOString()
}

export class Budgets {
  private host: BudgetHost
  /** Totals of ended child trees: they cannot change. */
  private ended = new Map<string, Spent>()
  private today?: { since: string; runs: Map<string, DayRun> }

  constructor(host: BudgetHost) {
    this.host = host
  }

  private fold(id: string): Fold | undefined {
    const held = this.host.live(id)
    if (held) return held.fold
    try {
      // A spilled value is never a usage number, so the events need no hydration here.
      return foldAll(readEvents(this.host.root, id), id)
    } catch { return }
  }

  /** The run and every child it ever started. */
  private tree(fold: Fold): Spent {
    let total = spentOf(fold.run.usage)
    for (const id of fold.children) {
      let child = this.ended.get(id)
      if (!child) {
        const found = this.fold(id)
        if (!found) continue
        child = this.tree(found)
        if (TERMINAL.has(found.run.status)) this.ended.set(id, child)
      }
      total = plus(total, child)
    }
    return total
  }

  // ---- the day limit -----------------------------------------------------------------------------------------

  private load(id: string, since: string): DayRun {
    const run: DayRun = { cost: 0, counted: false }
    try {
      for (const event of readEvents(this.host.root, id)) add(run, event, since)
    } catch { /* a broken journal is reported by doctor */ }
    return run
  }

  private day(): { since: string; runs: Map<string, DayRun> } {
    const since = midnight(this.host.now())
    if (this.today?.since === since) return this.today
    const runs = new Map<string, DayRun>()
    for (const id of runIds(this.host.root)) {
      // A journal not written since midnight has no start or resume today.
      try { if (statSync(journalPath(this.host.root, id)).mtime.toISOString() < since) continue } catch { continue }
      runs.set(id, this.load(id, since))
    }
    return this.today = { since, runs }
  }

  /** Cost of the runs started or resumed today, `including` those about to be. */
  private dayCost(including: string[]): number {
    const { since, runs } = this.day()
    for (const id of including) {
      const run = runs.get(id) ?? this.load(id, since)
      run.counted = true
      runs.set(id, run)
    }
    let total = 0
    for (const run of runs.values()) if (run.counted) total += run.cost
    return total
  }

  /** Called for every event the engine appends, so the day total needs no second read. */
  note(id: string, event: FlowEvent) {
    const today = this.today
    if (!today || !["run_started", "run_resumed", "attempt_finished"].includes(event.type)) return
    const known = today.runs.get(id)
    if (known) add(known, event, today.since)
    else today.runs.set(id, this.load(id, today.since))
  }

  // ---- checks ------------------------------------------------------------------------------------------------

  /** The run and its parents, the top one last. */
  private chain(live: Live): Live[] {
    const out = [live]
    for (let parent = live.fold.run.parent; parent; ) {
      const next = this.host.live(parent.run)
      if (!next) break
      out.push(next)
      parent = next.fold.run.parent
    }
    return out
  }

  private over(chain: Live[]): string | undefined {
    const limits = this.host.config().limits
    for (const [i, { fold }] of chain.entries()) {
      const isTop = i === chain.length - 1
      const budgets = [
        { what: `the budget of ${fold.run.flow}`, cost: fold.run.def.budget?.cost_usd, tokens: fold.run.def.budget?.tokens },
        { what: "the run limit", cost: isTop ? limits?.run_cost_usd : undefined, tokens: isTop ? limits?.run_tokens : undefined },
      ].filter((b) => b.cost !== undefined || b.tokens !== undefined)
      if (!budgets.length) continue
      const all = this.tree(fold)
      const from = spentOf(fold.baseline)
      const cost = all.cost - from.cost
      const tokens = all.tokens - from.tokens
      for (const budget of budgets) {
        if (budget.cost !== undefined && cost >= budget.cost) return `spent ${money(cost)}, ${budget.what} is ${money(budget.cost)}`
        if (budget.tokens !== undefined && tokens >= budget.tokens) return `used ${tokens} tokens, ${budget.what} is ${budget.tokens}`
      }
    }
    const daily = limits?.day_cost_usd
    if (daily === undefined) return
    const top = chain.at(-1)!.fold
    const total = this.dayCost([])
    const cost = total - (top.day?.day === this.today!.since ? top.day.cost : 0)
    if (cost >= daily) return `spent ${money(cost)} today, the daily limit is ${money(daily)}`
  }

  /** True when the attempt must not start: the top run and its children are then paused. */
  hold(live: Live): boolean {
    const chain = this.chain(live)
    const why = this.over(chain)
    if (why === undefined) return false
    this.pause(chain.at(-1)!, `${why}; resume to allow as much again`)
    return true
  }

  private pause(live: Live, message: string) {
    if (!live.fold.paused) this.host.emit(live, "run_paused", { reason: "budget", message })
    for (const child of this.host.children(live.id)) this.pause(child, message)
  }

  /** What `run_resumed` records, so that the next checks count from here. */
  allowance(live: Live): Record<string, unknown> {
    const spent = usageOf(this.tree(live.fold))
    if (this.host.config().limits?.day_cost_usd === undefined) return { spent }
    const cost = this.dayCost([live.id, ...this.host.children(live.id).map((c) => c.id)])
    return { spent, day: { day: this.today!.since, cost } }
  }
}

function add(run: DayRun, event: FlowEvent, since: string) {
  if ((event.type === "run_started" || event.type === "run_resumed") && event.ts >= since) run.counted = true
  if (event.type === "attempt_finished") run.cost += (event.data.usage as Usage | undefined)?.cost_usd ?? 0
}
