// What `validate` says about writes that nothing keeps a person in front of.
import type { Problems } from "../def/check.ts"
import { out, startNodes } from "../def/graph.ts"
import type { FlowEdge, FlowNode } from "../types.ts"
import { isWrite } from "./nodes.ts"

export function checkWrites(problems: Problems, nodes: FlowNode[], edges: FlowEdge[]): void {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  // Everything a run can reach without passing a person.
  const unasked = new Set(startNodes({ nodes, edges }))
  for (const id of unasked) {
    if (byId.get(id)?.type === "human") continue
    for (const edge of out({ nodes, edges }, id)) if (!edge.loop) unasked.add(edge.to)
  }
  for (const node of nodes) {
    if (!isWrite(node)) continue
    const hint = node.type === "tool" ? ' (if the tool only reads, say "effect: read")' : ""
    if (unasked.has(node.id)) problems.warn(`nodes.${node.id}`, `writes outside, and a run can get here with no person asked: put a human node before it${hint}`)
    for (const edge of edges) {
      const from = byId.get(edge.from)
      if (edge.to !== node.id || edge.loop || edge.on !== "success" || edge.when || from?.type !== "human") continue
      problems.warn(`nodes.${node.id}`, `runs whatever "${from.id}" answers, a rejection too: add when: "output.choice == '${from.options[0]?.id ?? "approve"}'" to the edge`)
    }
  }
}
