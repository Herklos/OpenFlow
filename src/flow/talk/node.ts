// What `chat` shares with `agent`: a model is asked, so caps, suspensions and catalogs count it too.
import type { AgentNode, ChatNode, FlowNode } from "../types.ts"

export type Talker = AgentNode | ChatNode

export const asksModel = (node: FlowNode): node is Talker => node.type === "agent" || node.type === "chat"
