import { REPEATS } from "../calendar/repeat.ts"
import { CALENDAR } from "../calendar/work.ts"
import { atTime } from "../def/functions/clock.ts"
import { ZONE } from "../time/zone.ts"
import type { ChatState, Json, NodeState } from "../types.ts"
import type { Fold } from "./fold.ts"
import { unitKey } from "./fold.ts"
import { costOf, nodeCost } from "./state/cost.ts"

export type Scope = { [key: string]: Json }

/** `now` defaults to the start of `node`, and without one to the last event. */
export function scopeOf(fold: Fold, node?: string, index?: number, now = (node === undefined ? undefined : fold.nodes[node]?.now) ?? fold.at): Scope {
  const run = fold.run
  const nodes: Scope = {}
  for (const state of Object.values(run.nodes)) {
    const worktree = fold.nodes[state.id]!.worktrees[unitKey(index)] ?? state.worktree
    nodes[state.id] = { output: state.output ?? null, status: state.status, error: (state.error as Json | undefined) ?? null, visit: state.visit, worktree: (worktree as Json | undefined) ?? null, failed: (state.failed as Json | undefined) ?? [], cost_usd: nodeCost(fold, state.id), artifacts: (state.artifacts as Json | undefined) ?? [] }
    if (state.proposals) (nodes[state.id] as Scope).proposals = state.proposals.map(({ id, output, model, picked, why }) => ({ id, output: output ?? null, model: model ?? null, picked: !!picked, why: why ?? null }))
    if (state.chat) (nodes[state.id] as Scope).messages = messagesOf(state, index, fold.run.def.nodes.find((n) => n.id === state.id)!.for_each !== undefined)
  }
  const scope: Scope = atTime({ inputs: run.inputs, nodes, run: { id: run.id, flow: run.flow, by: run.by ?? null, cost_usd: costOf(run) }, state: fold.state ?? {} }, now)
  if (run.def.calendar) Object.assign(scope, { [CALENDAR]: run.def.calendar })
  if (run.def.timezone) Object.assign(scope, { [ZONE]: run.def.timezone })
  if (run.def.repeats) Object.assign(scope, { [REPEATS]: run.def.repeats })
  if (node !== undefined && index !== undefined) {
    scope.item = fold.nodes[node]!.items?.[index] ?? null
    scope.index = index
  }
  return scope
}

/** `{by, text, at}` of a conversation; for a fan-out read from outside, one list per item. */
function messagesOf(state: NodeState, index: number | undefined, many: boolean): Json {
  const list = (chat?: ChatState) => (chat?.messages ?? []).map(({ by, text, at }) => ({ by, text, at }))
  const own = state.chat!.find((c) => c.index === index)
  return many && !own ? state.chat!.map(list) : list(own)
}

export function textOf(value: Json): string {
  if (value === null) return ""
  return typeof value === "string" ? value : JSON.stringify(value)
}
