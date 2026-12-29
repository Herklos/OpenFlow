// What a retry goes on with: a called flow that stopped half way is taken up where it stopped, and pays for no step twice.
import { isDeepStrictEqual } from "node:util"
import { loadFlow, loopRegion } from "../../def/index.ts"
import type { FlowsConfig, RunState } from "../../types.ts"
import { pinned } from "../exec/flow.ts"
import { unitKey } from "../fold.ts"
import { retryPlan } from "./resend.ts"

export type World = { root: string; config: FlowsConfig; read(id: string): RunState | undefined }
/** For each `flow` node, by the key of its item, the run it called. */
export type Onward = Record<string, Record<string, string>>

const plain = (value: unknown) => JSON.parse(JSON.stringify(value))

/** A run keeps the definition it was started with: whether the flow, its prompts and models are still the same. */
export function unchanged({ root, config, read }: World, run: RunState): boolean {
  const def = loadFlow(root, config, run.flow)?.def
  return !!def && isDeepStrictEqual(plain(pinned(root, config, def, run.parent && read(run.parent.run)?.def.timezone)), plain(run.def))
}

/**
 * `changed`: the called runs that start from their first step after all, since their flow is another one now: whoever
 * mended the flow wants the new one. A node whose inputs may differ, because a step before it runs again, is in neither.
 */
export function onward(world: World, run: RunState, reset: string[], all = false): { runs: Onward; changed: RunState[] } {
  const runs: Onward = {}, changed: RunState[] = []
  for (const node of all ? [] : run.def.nodes) {
    if (node.type !== "flow" || !reset.includes(node.id) || reset.some((id) => id !== node.id && loopRegion(run.def, id).includes(node.id))) continue
    run.nodes[node.id]!.children.forEach((id, i) => {
      const child = id ? world.read(id) : undefined
      if (!child || (child.status !== "failed" && child.status !== "cancelled") || "error" in retryPlan(child)) return
      if (!unchanged(world, child)) return void changed.push(child)
      ;(runs[node.id] ??= {})[unitKey(node.for_each ? i : undefined)] = id!
    })
  }
  return { runs, changed }
}

/** The step whose refused answer a person can take: a read-only agent that answered while files of the checkout changed, here or in a called flow. */
export function acceptable(world: World, run: RunState, name = run.error?.node): { accept: string; run: string } | { error: string } {
  const node = run.def.nodes.find((n) => n.id === name)
  const last = name === undefined ? undefined : run.nodes[name]
  const none = { error: `${name === undefined ? `run ${run.id}` : `"${name}"`} has no refused answer to accept: only a read-only step that failed since files changed while it ran has one` }
  if (!node || last?.status !== "failed") return none
  if (node.type === "flow" && !node.for_each) {
    const plan = retryPlan(run, name)
    const id = "error" in plan ? undefined : onward(world, run, plan.reset).runs[node.id]?.[""]
    const child = id === undefined ? undefined : world.read(id)
    const below = child ? acceptable(world, child) : none
    return "error" in below ? below : { accept: node.id, run: run.id }
  }
  if (last.error?.code !== "wrote_files" || last.output === undefined || last.output === null) return none
  if (node.for_each || (node.type === "agent" && (node.artifacts || node.proposals))) return { error: `"${node.id}" has several answers or files to collect: retry it` }
  return { accept: node.id, run: run.id }
}

type Retried = { node?: string; reset: string[]; forced: string[]; all?: true; accept?: string; onward?: Onward }

/** What `run_retried` says. */
export function retried(world: World, run: RunState, how: { node?: string; all?: boolean; accept?: boolean }): Retried | { error: string; message: string } {
  const plan = retryPlan(run, how.node)
  if ("error" in plan) return plan
  const taken = how.accept ? acceptable(world, run, how.node) : undefined
  if (taken && "error" in taken) return { error: "nothing_to_accept", message: taken.error }
  const { runs } = onward(world, run, plan.reset, how.all)
  return { node: how.node, ...plan, ...(how.all ? { all: true as const } : {}), ...(taken ? { accept: taken.accept } : {}), ...(Object.keys(runs).length ? { onward: runs } : {}) }
}
