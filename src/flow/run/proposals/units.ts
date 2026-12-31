// Proposals run as units of their node: index 0..count-1, and one more (index count) that picks.
import { randomInt } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { AgentNode, FlowNode, OutputSchema } from "../../types.ts"
import { unitKey, type NodeMeta, type Unit } from "../fold.ts"
import { LETTERS } from "./fold.ts"

export type Proposing = AgentNode & { proposals: NonNullable<AgentNode["proposals"]> }

export const isProposing = (node: FlowNode): node is Proposing => node.type === "agent" && !!node.proposals

/** Which unit is `A`, which `B`: drawn once per visit and journaled, so an id says nothing about the model. */
export function draw(count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[order[i], order[j]] = [order[j]!, order[i]!]
  }
  return order
}

export const idOf = (order: number[], index: number) => LETTERS[order.indexOf(index)]!

const spent = (node: Proposing, unit: Unit | undefined) =>
  !!unit && (unit.state === "done" || (unit.state === "failed" && (unit.failures > node.retry.max || unit.error?.retryable === false)))

export const settled = (node: Proposing, meta: NodeMeta) =>
  Array.from({ length: node.proposals.count }, (_, i) => meta.units[unitKey(i)]).every((unit) => spent(node, unit))

/** The proposals that succeeded, in the order of their ids. */
export const succeeded = (node: Proposing, meta: NodeMeta): Unit[] =>
  (meta.order ?? []).flatMap((index) => (meta.units[unitKey(index)]?.state === "done" ? [meta.units[unitKey(index)]!] : []))

/** The same answer from every proposal leaves nothing to choose. Worktrees can differ in what they changed. */
export function agreed(node: Proposing, meta: NodeMeta): boolean {
  const [first, ...rest] = succeeded(node, meta)
  return node.isolation !== "worktree" && node.proposals.pick !== "first_valid" && rest.length > 0 && rest.every((unit) => isDeepStrictEqual(unit.output, first!.output))
}

/** A judge or a person is asked only when there is something to choose between. */
export function totalUnits(node: Proposing, meta: NodeMeta): number {
  const { count, pick } = node.proposals
  if (pick === "first_valid" || (settled(node, meta) && (succeeded(node, meta).length < 2 || agreed(node, meta)))) return count
  return count + 1
}

export const isPicker = (node: Proposing, index: number | undefined) => index === node.proposals.count

function verdict(ids: string[]): OutputSchema {
  return { type: "object", required: ["pick", "why"], properties: { pick: { type: "string", enum: ids }, why: { type: "string" } } }
}

/** What one unit runs as: a plain agent node with that proposal's model, or the judge. */
export function variant(node: Proposing, meta: NodeMeta, index: number): AgentNode {
  const { proposals, ...plain } = node
  if (isPicker(node, index)) {
    const judge = proposals.judge
    // A person picks: no model is asked.
    if (!judge) return plain
    return {
      id: node.id, type: "agent", title: node.title, join: node.join, retry: node.retry, timeout_ms: node.timeout_ms, idle_timeout_ms: node.idle_timeout_ms, finish_after_ms: node.finish_after_ms, on_interrupt: node.on_interrupt,
      provider: node.provider, model: judge.model, fallback_models: judge.fallback_models, prompt: judge.prompt, system: judge.system, standing: judge.standing, skills: judge.skills, max_cost_usd: node.max_cost_usd, attach: judge.attach, attach_skip: judge.attach_skip,
      output: verdict(succeeded(node, meta).map((unit) => idOf(meta.order!, unit.index!))), isolation: "none", independent_of: [], session: "new", env: node.env, options: node.options,
    }
  }
  const names = proposals.models
  const choice = proposals.choices?.[index % proposals.choices.length] ?? (names ? { model: names[index % names.length]!, fallback_models: node.fallback_models } : undefined)
  return choice ? { ...plain, ...choice } : plain
}
