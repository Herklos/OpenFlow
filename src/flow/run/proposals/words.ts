// How `status` and `log` name the units of a node with proposals.
import type { NodeState } from "../../types.ts"

export const unitName = (node: NodeState, index: number): string => {
  if (!node.proposals) return ` item ${index}`
  const found = node.proposals.find((p) => p.index === index)
  return found ? ` proposal ${found.id} (--index ${index})` : " judge"
}

export function proposalLines(node: NodeState): string[] {
  return (node.proposals ?? []).map((p) => {
    const state = p.error ? `failed: ${p.error.message.split("\n")[0]!.slice(0, 160)}` : p.picked ? `picked: ${(p.why ?? "").split("\n")[0]!.slice(0, 160)}` : p.output === undefined ? "at work" : "done"
    return `proposal ${p.id}${p.model ? `  ${p.model}` : ""}  ${state}  (--index ${p.index})`
  })
}
