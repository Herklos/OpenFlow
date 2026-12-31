// The engine: journal first, fold, ask the scheduler, act. One per host process.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { maskData } from "../connect/mask.ts"
import type { Gesture, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { act, finishRun, letGo } from "./act.ts"
import { finishAttempt } from "./launch.ts"
import { Budgets } from "./budget.ts"
import { fail, messageOf, overBudget, type Outcome } from "./exec/outcome.ts"
import type { Talker } from "../talk/node.ts"
import { chatOf } from "../talk/transcript.ts"
import { applyEvent, foldAll, TERMINAL, unitKey } from "./fold.ts"
import { copyKeptFiles } from "./items/kept.ts"
import type { Kept } from "./items/remember.ts"
import { holdSuspended, releaseSuspended, type GateHost } from "./suspend/gate.ts"
import { applyGesture, type Applied, type GestureHost } from "./gestures.ts"
import { answerWaiting } from "../rules/answer.ts"
import { hydrate, Journal, journalPath, nodeDir, spill } from "./journal.ts"
import { jobKey, type EngineOptions, type Job, type Live, type Position } from "./live.ts"
import { keep } from "./state/keep.ts"
import { busyWith, holderOf } from "./state/queue.ts"
import { lateUsed, readUsed } from "./state/usage.ts"
import { listRuns, readRun, runIds } from "./read.ts"
import { cancelAndForget } from "../privacy/cancel.ts"
import { exhaustedUnit, plan, type World } from "./scheduler.ts"
import { stopOver, type StopHost } from "./state/stop.ts"
import { needsOf, orphaned, slotsOf } from "./state/world.ts"
import { Waits } from "../waits/watch.ts"

export class Engine {
  readonly options: EngineOptions
  private runs = new Map<string, Live>()
  private jobs = new Map<Promise<void>, () => void>() // what is told of a cancelled one that has not stopped when the host closes
  private unwinding = new Map<string, number>()
  private waiters: { run?: string; resolve: () => void }[] = []
  private dirty = new Set<string>()
  private timer: unknown
  private pumping = false
  private closed = false
  private checking = false
  private budgets: Budgets
  private seen: StopHost
  private waits: Waits

  constructor(options: EngineOptions) {
    this.options = options
    this.seen = {
      root: options.root,
      config: () => options.config(),
      live: (id) => this.runs.get(id),
      lives: () => this.runs.values(),
      children: (id) => this.host().children(id),
      emit: (live, type, data) => this.emit(live, type, data),
    }
    this.budgets = new Budgets({ ...this.seen, now: () => this.now(), testing: !!options.stub })
    this.waits = new Waits({ ...this.seen, now: () => this.now().getTime(), finish: (live, at, outcome) => finishAttempt(this.host(), live, at, outcome) })
  }

  async open(): Promise<void> {
    for (const id of runIds(this.options.root)) {
      try {
        const run = readRun(this.options.root, id)
        if (run && !TERMINAL.has(run.status)) this.reopen(id)
      } catch { /* damaged: the host, `status` and `needs` name it */ }
    }
    // Before the interrupts: an attempt that died over a cap ends as one that was stopped.
    this.stopOver()
    for (const live of this.runs.values()) this.interrupt(live)
    this.release()
  }

  /** Stops the attempts whose usage passes a cap. `openflow test` spends nothing. */
  private stopOver(): boolean {
    return !this.closed && !this.options.stub && stopOver(this.seen, this.budgets)
  }

  /** Lets the runs go on whose provider is no longer suspended. The host asks now and then. */
  release(): void {
    if (this.closed) return
    releaseSuspended(this.gate(), this.runs.values())
    this.pump()
  }

  /** Looks whether what the runs wait for has arrived. The host asks now and then. */
  look(): void {
    if (!this.closed && this.waits.look(() => this.pump())) this.pump()
  }

  /** Attempts that were running when the last host stopped. Waiting people, timers and child runs carry on. */
  private interrupt(live: Live) {
    for (const [node, meta] of Object.entries(live.fold.nodes)) {
      if (!meta.active) continue
      for (const unit of Object.values(meta.units)) {
        if (unit.state !== "running" || (unit.request && unit.request.kind !== "tool") || unit.until || unit.awaits || unit.child) continue
        if (chatOf(live.fold.run.nodes[node]!, unit.index)?.replying === false) continue
        this.emit(live, "node_interrupted", { node, visit: live.fold.run.nodes[node]!.visit, index: unit.index, attempt: unit.attempts, ...readUsed(this.options.root, live.id, { node, visit: live.fold.run.nodes[node]!.visit, index: unit.index, attempt: unit.attempts }) })
      }
    }
  }

  /** `sentAt`: when a gesture that waited in the inbox was sent. */
  async apply(gesture: Gesture, sentAt?: number, id?: string): Promise<Applied> {
    if (this.closed) return { ok: false, error: "closed", message: "the engine is closed" }
    const result = gesture.type === "forget" && gesture.cancel ? await cancelAndForget(this.host(), gesture, () => { this.reap(); this.pump() }) : applyGesture(this.host(), gesture, sentAt, id)
    this.reap()
    this.pump()
    return result
  }

  working = () => this.jobs.size > 0

  get(id: string): RunState | undefined {
    const live = this.runs.get(id)
    return live ? structuredClone(live.fold.run) : readRun(this.options.root, id)
  }

  list(): RunState[] {
    return listRuns(this.options.root)
  }

  needs(): NeedItem[] {
    return needsOf(this.runs.values())
  }

  idle(run?: string): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push({ run, resolve })
      this.wake()
    })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.disarm()
    await this.waits.close()
    for (const live of this.runs.values()) for (const job of live.jobs.values()) job.controller.abort()
    let limit: NodeJS.Timeout | undefined
    await Promise.race([Promise.allSettled([...this.jobs.keys()]), new Promise((r) => { limit = setTimeout(r, (this.options.killGraceMs ?? 2000) + 3000) })])
    clearTimeout(limit)
    for (const late of this.jobs.values()) late()
    for (const live of this.runs.values()) letGo(this.options.root, live, !!this.unwinding.get(live.id))
    this.runs.clear()
    for (const waiter of this.waiters.splice(0)) waiter.resolve()
  }

  /** One check for what is told in the same moment: a second would take the first stop for new spending. */
  private used() {
    if (this.checking) return
    this.checking = true
    queueMicrotask(() => {
      this.checking = false
      if (this.stopOver()) this.pump()
    })
  }

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }

  private host(): GestureHost {
    return {
      options: this.options,
      now: () => this.now(),
      emit: (live, type, data) => this.emit(live, type, data),
      create: (id, data) => this.create(id, data),
      lookup: (id) => this.runs.get(id)?.fold.run ?? readRun(this.options.root, id),
      start: (live, at, work) => this.start(live, at, work),
      busy: (flow, queue, parent) => busyWith(this.runs, flow, queue, parent),
      live: (id) => this.runs.get(id), open: () => this.runs.values(),
      reopen: (id) => this.reopen(id),
      children: (id) => [...this.runs.values()].filter((l) => l.fold.run.parent?.run === id),
      hold: (live, node) => this.budgets.hold(live, node) || (!this.options.stub && holdSuspended(this.gate(), live, node)),
      refusal: (live, node, model) => this.budgets.refusal(live, node, model),
      used: () => this.used(),
      allowance: (live) => this.budgets.allowance(live),
      poke: () => this.pump(),
    }
  }

  private gate(): GateHost {
    const { root, config } = this.options
    return { root, config, live: (id) => this.runs.get(id), children: (id) => this.host().children(id), emit: (live, type, data) => this.emit(live, type, data) }
  }

  private emit(live: Live, type: string, data: Record<string, unknown>) {
    const { root } = this.options
    const written = live.journal.append(type, spill(root, live.id, data), this.now().toISOString())
    applyEvent(live.fold, hydrate(root, live.id, written))
    this.budgets.note(live.id, written)
    keep(root, live.fold, type, maskData(data))
    this.dirty.add(live.id)
    if (type === "node_started" && data.kept) copyKeptFiles(root, live.id, data.node as string, data.visit as number, data.kept as Kept)
    if ((type === "attempt_finished" || type === "node_decided") && typeof data.node === "string") this.saveOutput(live, data)
    // What was picked is the node's output, read as that of any other node.
    if (type === "node_finished" && data.picked) this.writeOutput(live, data, data.output)
  }

  private saveOutput(live: Live, data: Record<string, unknown>) {
    const index = data.index as number | undefined
    const unit = live.fold.nodes[data.node as string]?.units[unitKey(index)]
    if (unit?.state === "done") this.writeOutput(live, data, unit.output)
  }

  private writeOutput(live: Live, data: Record<string, unknown>, output: unknown) {
    const index = data.picked ? undefined : (data.index as number | undefined)
    const dir = nodeDir(this.options.root, live.id, data.node as string, data.visit as number, index)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "output.json"), JSON.stringify(output ?? null, null, 2))
  }

  private create(id: string, data: Record<string, unknown>): Live {
    const journal = Journal.open(journalPath(this.options.root, id))
    const written = journal.append("run_created", { id, ...data }, this.now().toISOString())
    const live: Live = { id, journal, fold: foldAll([written], id)!, jobs: new Map(), blocked: false }
    this.runs.set(id, live)
    this.dirty.add(id)
    return live
  }

  private reopen(id: string): Live | undefined {
    const held = this.runs.get(id)
    if (held) return held
    const journal = Journal.open(journalPath(this.options.root, id))
    const fold = foldAll(journal.events.map((e) => hydrate(this.options.root, id, e)), id)
    if (!fold) {
      journal.close()
      return
    }
    const live: Live = { id, journal, fold, jobs: new Map(), blocked: false }
    this.runs.set(id, live)
    return live
  }

  private start(live: Live, at: Position, work: (signal: AbortSignal) => Promise<Outcome>) {
    const controller = new AbortController()
    const key = jobKey(at)
    this.unwinding.set(live.id, (this.unwinding.get(live.id) ?? 0) + 1)
    const done: Promise<void> = Promise.resolve()
      .then(() => work(controller.signal))
      .catch((e) => fail("engine_error", messageOf(e)))
      .then((outcome) => {
        this.unwinding.set(live.id, this.unwinding.get(live.id)! - 1)
        this.jobs.delete(done)
        const { stop } = job, current = live.jobs.get(key) === job
        // While the host closes, one that a cap or a person stopped is journaled too: no later host asks what it used.
        if (this.closed && !(this.runs.has(live.id) && (stop || !current))) return
        if (current) {
          live.jobs.delete(key)
          const { reply, ...ended } = stop ? overBudget(outcome, stop) : outcome
          if (reply !== undefined) this.emit(live, "chat_message", { ...at, by: "agent", text: reply, usage: ended.usage, model: ended.model })
          this.emit(live, "attempt_finished", { ...at, ...ended })
        } else if (lateUsed(outcome)) this.emit(live, "attempt_spent", { ...at, ...lateUsed(outcome) })
        this.pump()
      })
      .catch((e) => console.error(`openflow: run ${live.id}: ${messageOf(e)}`))
    const job: Job = { controller, done }
    live.jobs.set(key, job)
    this.jobs.set(done, () => { const used = live.jobs.get(key) !== job && readUsed(this.options.root, live.id, at); if (used) this.emit(live, "attempt_spent", { ...at, usage: used.usage, model: used.model }) })
  }

  /** Stops the work of every attempt the journal no longer counts as running. */
  private reap() {
    for (const live of this.runs.values()) {
      if (!live.jobs.size) continue
      const current = new Set<string>()
      for (const [node, meta] of Object.entries(live.fold.nodes)) {
        if (!meta.active) continue
        const visit = live.fold.run.nodes[node]!.visit
        for (const u of Object.values(meta.units)) if (u.state === "running") current.add(jobKey({ node, visit, index: u.index, attempt: u.attempts }))
      }
      for (const [key, job] of live.jobs) {
        if (current.has(key)) continue
        live.jobs.delete(key)
        job.controller.abort()
      }
    }
  }

  private world(live: Live): World {
    const child = (id: string) => this.runs.get(id)?.fold.run ?? readRun(this.options.root, id)
    return Object.assign(slotsOf(this.runs.values(), live), { now: this.now().getTime(), config: this.options.config(), child, holdDue: this.options.holdDue, holder: () => holderOf(this.runs, live.fold.run), waits: (node: Talker) => this.budgets.waits(live, node) })
  }

  private step(live: Live): { acted: boolean; wake?: number } {
    const host = this.host()
    try {
      if (orphaned(live, (id) => this.runs.get(id))) {
        finishRun(host, live, "cancelled", { code: "cancelled", message: "the parent run moved on" })
        return { acted: true }
      }
      if (this.budgets.dawn(live)) return { acted: true }
      const next = plan(live.fold, this.world(live))
      live.blocked = next.blocked
      if (next.action) act(host, live, next.action)
      const dawn = this.budgets.nextDawn(live)
      return { acted: !!next.action, wake: dawn === undefined ? next.wake : Math.min(dawn, next.wake ?? dawn) }
    } catch (e) {
      if (TERMINAL.has(live.fold.run.status)) throw e
      finishRun(host, live, "failed", { code: "engine_error", message: messageOf(e) })
      return { acted: true }
    }
  }

  /** Runs every step that can be taken now. Synchronous, so nothing interleaves with a decision. */
  private pump() {
    if (this.closed || this.pumping) return
    this.pumping = true
    let wake: number | undefined
    try {
      for (let acted = true; acted; ) {
        acted = false
        wake = undefined
        for (const live of [...this.runs.values()].filter((one) => !TERMINAL.has(one.fold.run.status))) {
          const result = this.step(live)
          if (result.wake !== undefined) wake = Math.min(wake ?? result.wake, result.wake)
          const { answer } = this.options
          if (result.acted || (answer && answerWaiting(live, answer, (gesture) => applyGesture(this.host(), gesture)))) {
            acted = true
            this.reap()
          }
        }
      }
    } finally {
      this.pumping = false
    }
    this.disarm()
    if (wake !== undefined) this.arm(wake - this.now().getTime())
    this.announce()
    this.retire()
    this.wake()
  }

  private arm(ms: number) {
    const set = this.options.setTimer ?? ((fn: () => void, delay: number) => setTimeout(fn, delay))
    this.timer = set(() => {
      this.timer = undefined
      this.pump()
    }, Math.min(Math.max(ms, 0), 2 ** 31 - 1))
  }

  private disarm() {
    if (this.timer === undefined) return
    const clear = this.options.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout))
    clear(this.timer)
    this.timer = undefined
  }

  private announce() {
    for (const id of [...this.dirty]) {
      this.dirty.delete(id)
      const run = this.get(id)
      if (run) this.options.onChange?.(run)
    }
  }

  private retire() {
    for (const [id, live] of this.runs) {
      // An attempt that is still stopping has yet to say what it spent.
      if (!TERMINAL.has(live.fold.run.status) || this.unwinding.get(id)) continue
      letGo(this.options.root, live, false)
      this.runs.delete(id)
    }
  }

  /** Nothing will move this run until a person does. */
  quiet(id: string): boolean {
    if (this.unwinding.get(id)) return false
    const live = this.runs.get(id)
    if (!live) return true
    const { fold } = live
    if (!fold.started) return !!fold.run.waits_for && this.quiet(fold.run.waits_for)
    if (live.blocked) return false
    let person = false
    for (const [node, meta] of Object.entries(fold.nodes)) {
      if (!meta.active) continue
      for (const unit of Object.values(meta.units)) {
        if (unit.request) person = true
        else if (unit.state === "done") continue
        else if (unit.child) {
          if (!this.quiet(unit.child)) return false
          person = true
        } else if (unit.state === "running") return false
        // A retry or a rerun that is still to come.
        else if (!fold.paused && !exhaustedUnit(fold.run.def.nodes.find((n) => n.id === node)!, unit)) return false
      }
    }
    return fold.paused || person
  }

  private wake() {
    if (this.pumping) return
    this.waiters = this.waiters.filter((w) => {
      const done = this.closed || (w.run ? this.quiet(w.run) : [...this.runs.keys()].every((id) => this.quiet(id)))
      if (done) w.resolve()
      return !done
    })
  }
}
