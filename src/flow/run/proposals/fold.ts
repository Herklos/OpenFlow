// The list of proposals as folded from the units of their node. The web page folds journals too: nothing of node here.
import type { NodeState } from "../../types.ts"
import { unitKey, type NodeMeta } from "../fold.ts"

export const LETTERS = "ABCDEFGH"
export type Picked = { id: string; index: number; why: string }

export function proposalsOf(node: NodeState, meta: NodeMeta) {
  node.proposals = meta.order!.map((index, i) => {
    const unit = meta.units[unitKey(index)]
    return { id: LETTERS[i]!, index, ...(unit?.state === "done" ? { output: unit.output ?? null } : {}), ...(unit?.error ? { error: unit.error } : {}) }
  })
}

/** Models are told now that one is picked, and its worktree becomes the node's. */
export function pickProposal(node: NodeState, meta: NodeMeta, picked: Picked) {
  proposalsOf(node, meta)
  for (const one of node.proposals!) {
    const model = meta.units[unitKey(one.index)]?.attempt?.model
    Object.assign(one, { picked: one.id === picked.id, ...(model ? { model } : {}), ...(one.id === picked.id ? { why: picked.why } : {}) })
  }
  for (const [key, unit] of Object.entries(meta.units)) if (key !== unitKey(picked.index)) delete unit.artifacts
  node.model = meta.units[unitKey(picked.index)]?.attempt?.model ?? node.model
  node.artifacts = meta.units[unitKey(picked.index)]?.artifacts
  if (!node.artifacts) delete node.artifacts
  const tree = meta.worktrees[unitKey(picked.index)]
  if (!tree) return
  node.worktree = meta.picked = tree
  meta.worktrees = {}
}
