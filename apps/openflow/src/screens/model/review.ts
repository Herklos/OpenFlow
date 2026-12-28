// Which steps were checked by another model of the same maker, which sees less than a model of another one. Pure.
import type { FlowNode, NodeState, RunState } from "../../../../../src/flow/types.ts"
import { nodeTitle } from "../../model/node-text.ts"

export const sameMaker = (state: NodeState | undefined): boolean => (state as { independence?: string } | undefined)?.independence === "model"

/** The steps that lead to this one, near ones first. */
export function before(run: RunState, id: string): FlowNode[] {
  const seen = new Set([id])
  const found: FlowNode[] = []
  for (const at of seen) {
    for (const edge of run.def.edges) {
      if (edge.to !== at || seen.has(edge.from)) continue
      seen.add(edge.from)
      const node = run.def.nodes.find((n) => n.id === edge.from)
      if (node) found.push(node)
    }
  }
  return found
}

export const SAME_MAKER = "Checked by another model of the same maker. Such a model can miss the same mistakes."

/** What a person should know before saying yes to work that was reviewed this way. */
export function reviewNote(run: RunState | undefined, id: string): string {
  const reviews = run ? before(run, id).filter((node) => sameMaker(run.nodes[node.id])) : []
  if (!reviews.length) return ""
  return `${reviews.map(nodeTitle).join(" and ")}: checked by another model of the same maker, which can miss the same mistakes. Look at it yourself with that in mind.`
}
