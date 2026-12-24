// What `chat` shares with `agent`: a model is asked, so caps, suspensions and catalogs count it too.
import type { AgentNode, ChatNode, FlowNode } from "../types.ts"

export type Talker = AgentNode | ChatNode

export const asksModel = (node: FlowNode): node is Talker => node.type === "agent" || node.type === "chat"

/** Every model the node names, as written: its own, those of its proposals and of their judge. */
export function namedBy(node: Talker): string[] {
  const proposals = node.type === "agent" ? node.proposals : undefined
  const judge = proposals?.judge
  return [node.model, ...node.fallback_models, ...(proposals?.models ?? []), judge?.model, ...(judge?.fallback_models ?? [])].filter((m): m is string => !!m)
}
