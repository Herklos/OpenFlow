// A run the engine holds open, and what the engine's parts need from it.
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import type { Talker } from "../talk/node.ts"
import type { DryRun } from "../dry/types.ts"
import type { AgentProvider, FlowNode, FlowsConfig, RunState } from "../types.ts"
import type { Outcome } from "./exec/outcome.ts"
import type { Answerer } from "../rules/answer.ts"
import type { Fold } from "./fold.ts"
import { runDir, type Journal } from "./journal.ts"
import type { Scope } from "./scope.ts"

export type Job = { controller: AbortController; done: Promise<void>; /** A cap was passed: how the attempt ends when it has stopped. */ stop?: { why: string; doing?: string } }

export type Live = {
  id: string
  fold: Fold
  journal: Journal
  /** Attempts waiting for the answer to a `tool` request, by job key. */
  asks?: Map<string, (answer: { allow: boolean; note?: string }) => void>
  /** Keyed by node, visit, item and attempt, so a late result finds nothing to write to. */
  jobs: Map<string, Job>
  blocked: boolean
}

export type EngineOptions = {
  root: string
  config: () => FlowsConfig
  providers: Map<string, AgentProvider>
  skillText?: (name: string) => string | undefined
  now?: () => Date
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  onChange?: (run: RunState) => void
  /** Time between SIGTERM and SIGKILL for script process groups. */
  killGraceMs?: number
  /** Due dates and reminders do not act by themselves. */
  holdDue?: boolean
  /** Inputs may name records that do not exist (`openflow test`, for a case that gives none). */
  anyRecord?: boolean
  /** Set by `openflow test`: a case starts runs as a trigger would, so the `when` of a record input does not refuse it. */
  noPerson?: boolean
  /** `openflow test` answers an attempt here, before any work is done. `undefined` runs the node for real. */
  stub?: (node: FlowNode, at: Position, scope: Scope) => Outcome | undefined
  answer?: Answerer
  /** `openflow run --dry`: what would leave the copy it works in is written down instead. */
  dry?: DryRun
}

export type Host = {
  options: EngineOptions
  now(): Date
  emit(live: Live, type: string, data: Record<string, unknown>): void
  create(id: string, data: Record<string, unknown>): Live
  lookup(id: string): RunState | undefined
  /** Every run that is held, those that wait included. */
  open(): Iterable<Live>
  /** A run that has ended, held again so that it can go on. */
  reopen(id: string): Live | undefined
  /** With `else: skip`: the run that keeps one of this flow and value from being started. */
  busy(flow: string, queue: RunState["queue"], parent?: RunState["parent"]): string | undefined
  /** Pauses the run tree instead of starting an agent attempt: a budget is used up, or its providers are suspended. */
  hold(live: Live, node: Talker): boolean
  /** Why a daily cap keeps this node from a fallback model. */
  refusal(live: Live, node: Talker, model: string): string | undefined
  /** An attempt has used more: a cap may be passed. */
  used(): void
  start(live: Live, at: Position, work: (signal: AbortSignal) => Promise<Outcome>): void
  /** Schedules again: something changed outside a job, such as a question an attempt asked. */
  poke(): void
}

export type Position = { node: string; visit: number; index?: number; attempt: number }

export const jobKey = (p: Position) => `${p.node}/${p.visit}/${p.index ?? ""}/${p.attempt}`

export function newRunId(now: Date, random: string): string {
  const s = now.toISOString().replace(/[-:]/g, "")
  return `r-${s.slice(0, 8)}-${s.slice(9, 15)}-${random}`
}

/** An id no run has: two that start in one second can draw the same digits, and would share a journal. */
export function freeRunId(root: string, now: Date, draw = () => randomBytes(4).toString("hex")): string {
  for (;;) {
    const id = newRunId(now, draw())
    if (!existsSync(runDir(root, id))) return id
  }
}
