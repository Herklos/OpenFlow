// Budgets, checked before an agent attempt starts. Usage is read from the journals; nothing here is state of a run.
import { cachedCatalog } from "../catalog/cache.ts"
import { readCaps } from "../limits/caps.ts"
import { judge, money, grantOf, type Attempt, type DayPause, type Verdict, type World } from "../limits/gate.ts"
import { Ledger, midnight, nextMidnight } from "../limits/ledger.ts"
import { totalOf } from "../limits/totals.ts"
import { levelsOf } from "../limits/levels.ts"
import type { LevelKind } from "../limits/levels.ts"
import type { FlowEvent, FlowsConfig, Usage } from "../types.ts"
import { asksModel, type Talker } from "../talk/node.ts"
import { foldAll, TERMINAL, type Fold } from "./fold.ts"
import type { Live } from "./live.ts"
import { readEvents } from "./read.ts"
import { counted } from "./state/stop.ts"
import { chainOf, working } from "./state/working.ts"

export type BudgetHost = {
  root: string
  config(): FlowsConfig
  now(): Date
  live(id: string): Live | undefined
  lives(): Iterable<Live>
  children(id: string): Live[]
  emit(live: Live, type: string, data: Record<string, unknown>): void
  /** `openflow test` spends nothing: daily caps do not apply. */
  testing: boolean
}

type Spent = { cost: number; tokens: number }

const spentOf = (u: Usage): Spent => ({ cost: u.cost_usd ?? 0, tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) })
const plus = (a: Spent, b: Spent): Spent => ({ cost: a.cost + b.cost, tokens: a.tokens + b.tokens })
const usageOf = (s: Spent): Usage => ({ cost_usd: s.cost, input_tokens: s.tokens })

export class Budgets {
  private host: BudgetHost
  /** Totals of ended child trees: they cannot change. */
  private ended = new Map<string, Spent>()
  private ledger: Ledger

  constructor(host: BudgetHost) {
    this.host = host
    this.ledger = new Ledger(host.root, () => host.now())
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

  /** What the run and its children have used since the last resume, attempts at work left out. */
  since(live: Live): Spent {
    const all = this.tree(live.fold)
    const from = spentOf(live.fold.baseline)
    return { cost: all.cost - from.cost, tokens: all.tokens - from.tokens }
  }

  today() {
    return { day: midnight(this.host.now()), entries: this.ledger.entries() }
  }

  /** Called for every event the engine appends, so the day total needs no second read. */
  note(id: string, event: FlowEvent) {
    this.ledger.note(id, event)
  }

  // ---- daily caps --------------------------------------------------------------------------------------------

  private attempt(chain: Live[], node: Talker, model = node.model ?? this.host.config().providers[node.provider]?.model): Attempt {
    return { flows: chain.map((l) => l.fold.run.flow), node: node.id, adapter: node.provider, model }
  }

  private running(): Attempt[] {
    return working(this.host).filter((w) => !w.unit.request).map((w) => ({ ...this.attempt(w.chain, w.node, w.unit.attempt?.model), spent: w.used?.usage.cost_usd }))
  }

  private world(chain: Live[]): World {
    const config = this.host.config()
    return {
      config, catalog: cachedCatalog(this.host.root), caps: readCaps(this.host.root, config),
      day: this.ledger.day(), entries: this.ledger.entries(), running: this.running(), grant: chain.at(-1)!.fold.day,
    }
  }

  private judge(live: Live, node: Talker, model?: string): Verdict {
    if (this.host.testing) return { go: true }
    const chain = chainOf(this.host, live)
    return judge(this.world(chain), this.attempt(chain, node, model))
  }

  /** The level of the cap the attempt would go over together with those running: it is asked about again when one ends. */
  waits(live: Live, node: Talker): string | undefined {
    const verdict = this.judge(live, node)
    return !verdict.go && verdict.wait ? verdict.level : undefined
  }

  /** Why a fallback model may not be used, if it may not. */
  refusal(live: Live, node: Talker, model: string): string | undefined {
    const verdict = this.judge(live, node, model)
    return verdict.go || verdict.wait ? undefined : verdict.why
  }

  /** A run a daily cap paused goes on by itself on the next day. */
  dawn(live: Live): boolean {
    const pause = live.fold.dayPause
    if (!live.fold.paused || !pause || pause.level === "unpriced" || pause.since >= midnight(this.host.now())) return false
    this.host.emit(live, "run_resumed", { midnight: true })
    return true
  }

  nextDawn(live: Live): number | undefined {
    const pause = live.fold.dayPause
    return live.fold.paused && pause && pause.level !== "unpriced" ? nextMidnight(new Date(pause.since)) : undefined
  }

  // ---- checks ------------------------------------------------------------------------------------------------

  /** The run and its parents, the top one last. */
  private over(chain: Live[]): string | undefined {
    const limits = this.host.config().limits
    for (const [i, { fold }] of chain.entries()) {
      const isTop = i === chain.length - 1
      const budgets = [
        { what: `the budget of ${fold.run.flow}`, cost: fold.run.def.budget?.cost_usd, tokens: fold.run.def.budget?.tokens },
        { what: "the run limit", cost: isTop ? limits?.run_cost_usd : undefined, tokens: isTop ? limits?.run_tokens : undefined },
      ].filter((b) => b.cost !== undefined || b.tokens !== undefined)
      if (!budgets.length) continue
      const { cost, tokens } = this.since(chain[i]!)
      for (const budget of budgets) {
        if (budget.cost !== undefined && cost >= budget.cost) return `spent ${money(cost)}, ${budget.what} is ${money(budget.cost)}`
        if (budget.tokens !== undefined && tokens >= budget.tokens) return `used ${tokens} tokens, ${budget.what} is ${budget.tokens}`
      }
    }
  }

  /** True when the attempt must not start: the top run and its children are then paused. */
  hold(live: Live, node: Talker): boolean {
    const chain = chainOf(this.host, live)
    const why = this.over(chain)
    if (why !== undefined) {
      this.pause(chain.at(-1)!, `${why}; resume to allow as much again`)
      return true
    }
    const verdict = this.judge(live, node)
    if (verdict.go || verdict.wait) return false
    this.pause(chain.at(-1)!, verdict.why, verdict.pause)
    return true
  }

  private pause(live: Live, message: string, day?: DayPause) {
    if (!live.fold.paused) this.host.emit(live, "run_paused", { reason: "budget", message, ...(day ? { day } : {}) })
    for (const child of this.host.children(live.id)) this.pause(child, message, day)
  }

  /** What `run_resumed` records, so that the next checks count from here: attempts still at work included. */
  allowance(live: Live): Record<string, unknown> {
    const at_work = working(this.host)
    const mine = at_work.filter((w) => w.chain.some((l) => l.id === live.id))
    const spent = usageOf(mine.reduce((sum, w) => plus(sum, { cost: w.cost, tokens: w.tokens }), this.tree(live.fold)))
    const pause = live.fold.dayPause
    const since = midnight(this.host.now())
    if (!pause) return { spent }
    const { at, allow } = grantOf(live.fold.day, since)
    // A yes to a model holds for the day it is given; a total from before midnight is already gone.
    if (pause.level === "unpriced") return { spent, day: { day: since, at, allow: [...allow, pause.model!] } }
    if (pause.since !== since) return { spent }
    // Only the level that stopped the run is granted again.
    const [kind, ...name] = pause.level.split(":")
    const config = this.host.config()
    const caps = readCaps(this.host.root, config)
    const total = totalOf(caps, { kind: kind as LevelKind, name: name.join(":") }, this.ledger.entries(), { config, catalog: cachedCatalog(this.host.root) })
    const running = at_work.filter((w) => levelsOf(caps, counted(this.host, w)).some((l) => l.key === pause.level)).reduce((sum, w) => sum + w.cost, 0)
    return { spent, day: { day: since, at: { ...at, [pause.level]: total.spent + running }, allow } }
  }
}
