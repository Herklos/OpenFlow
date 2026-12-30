// The `wait` nodes with `for` in the runs a host holds: the host has them looked at each time it goes round.
import { mask } from "../connect/mask.ts"
import type { FlowsConfig, WaitFor, WaitNode } from "../types.ts"
import type { Outcome } from "../run/exec/outcome.ts"
import { TERMINAL, type Unit } from "../run/fold.ts"
import { jobKey, type Live, type Position } from "../run/live.ts"
import { scopeOf } from "../run/scope.ts"
import { arrived, lookHere, lookThere } from "./look.ts"

/** Failures in a row before a run says that it cannot look: a service may be gone for a moment. */
const SAID = 3
const SLOWEST = 10 * 60_000

type Seen = { live: Live; at: Position; node: WaitNode & { for: WaitFor }; unit: Unit }
type Memory = { files: Set<string>; next: number; failures: number; asking?: boolean }
export type Watcher = {
  root: string
  config(): FlowsConfig
  now(): number
  lives(): Iterable<Live>
  emit(live: Live, type: string, data: Record<string, unknown>): void
  finish(live: Live, at: Position, outcome: Outcome): void
}

export class Waits {
  private memory = new Map<string, Memory>()
  private asking = new Set<Promise<void>>()
  private stop = new AbortController()
  private host: Watcher
  constructor(host: Watcher) { this.host = host }

  private *open(): Generator<Seen> {
    for (const live of this.host.lives()) {
      const { fold } = live
      if (TERMINAL.has(fold.run.status) || fold.paused) continue
      for (const node of fold.run.def.nodes) {
        const meta = fold.nodes[node.id]!
        if (!meta.active || node.type !== "wait" || !node.for) continue
        for (const unit of Object.values(meta.units)) {
          if (unit.state === "running" && unit.awaits) yield { live, unit, node: node as Seen["node"], at: { node: node.id, visit: fold.run.nodes[node.id]!.visit, index: unit.index, attempt: unit.attempts } }
        }
      }
    }
  }

  private problem({ live, at, unit }: Seen, message: string | null) {
    if ((unit.awaits?.problem ?? null) !== message) this.host.emit(live, "node_waiting", { ...at, problem: message })
  }

  /** Something is there, or the time is up. False when the run goes on waiting. */
  private settle(one: Seen, value: Parameters<typeof arrived>[1] | undefined): boolean {
    const late = one.unit.until !== undefined && Date.parse(one.unit.until) <= this.host.now()
    if (value === undefined && !late) return false
    this.host.finish(one.live, one.at, { status: "succeeded", output: arrived(one.node.for, value ?? null) })
    return true
  }

  /** Looks at each once. What has to be asked elsewhere is asked beside, and is told to `after` when it moves a run. */
  look(after: () => void): boolean {
    let moved = false
    const found = [...this.open()]
    const keys = new Set(found.map(({ live, at }) => `${live.id}/${jobKey(at)}`))
    for (const key of this.memory.keys()) if (!keys.has(key)) this.memory.delete(key)
    for (const one of found) {
      const key = `${one.live.id}/${jobKey(one.at)}`
      const memory = this.memory.get(key) ?? { files: new Set<string>(), next: 0, failures: 0 }
      this.memory.set(key, memory)
      const scope = scopeOf(one.live.fold, one.at.node, one.at.index)
      const it = one.node.for
      if ("check" in it) {
        const late = one.unit.until !== undefined && Date.parse(one.unit.until) <= this.host.now()
        if (memory.asking || (this.host.now() < memory.next && !late)) continue
        memory.asking = true
        const work: Promise<void> = this.ask(one, key, memory, scope, it.check).then((done) => { if (done) after() })
          .catch((e) => console.error(`openflow: run ${one.live.id}: ${(e as Error).message}`)).finally(() => { memory.asking = false; this.asking.delete(work) })
        this.asking.add(work)
        continue
      }
      let value
      try {
        value = lookHere(this.host.root, it, scope, memory.files)
        this.problem(one, null)
      } catch (e) {
        this.problem(one, mask((e as Error).message).slice(0, 500))
      }
      if (this.settle(one, value)) moved = true
    }
    return moved
  }

  private async ask(one: Seen, key: string, memory: Memory, scope: ReturnType<typeof scopeOf>, spec: Extract<WaitFor, { check: unknown }>["check"]): Promise<boolean> {
    let value, failed: { message: string; retryable?: boolean } | undefined
    try { value = await lookThere(this.host.root, this.host.config(), spec, scope, this.stop.signal) } catch (e) { failed = e as Error }
    // Meanwhile the run may have been cancelled or paused, or the host closed.
    const now = [...this.open()].find(({ live, at }) => `${live.id}/${jobKey(at)}` === key)
    if (this.stop.signal.aborted || !now) return false
    memory.failures = failed ? memory.failures + 1 : 0
    memory.next = this.host.now() + Math.max(spec.every_ms, Math.min(spec.every_ms * 2 ** Math.min(memory.failures, 20), SLOWEST))
    if (!failed) this.problem(now, null)
    else if (memory.failures >= SAID || failed.retryable === false) this.problem(now, mask(failed.message).slice(0, 500))
    return this.settle(now, value)
  }

  async close(): Promise<void> {
    this.stop.abort()
    await Promise.all(this.asking)
  }
}
