import type { FlowEdge, FlowNode } from "../../../../src/flow/types.ts"
import { clip, duration } from "./format.ts"

export const nodeTitle = (node: FlowNode): string => node.title ?? node.id

export const TYPE_NAMES: Record<FlowNode["type"], string> = { agent: "Agent", script: "Script", human: "Person", flow: "Flow", set: "Set values", wait: "Wait" }

/** The one line under a node title: what will do the work. */
export function nodeDetail(node: FlowNode, model?: string): string {
  if (node.type === "agent") {
    const used = model ?? node.model
    if (!used) return node.provider
    return used.startsWith(`${node.provider}/`) ? used : `${used} via ${node.provider}`
  }
  if (node.type === "script") return (node.run ?? node.file ?? "").split("\n")[0] ?? ""
  if (node.type === "human") return node.prompt.split("\n")[0] ?? ""
  if (node.type === "flow") return `Runs ${node.flow}`
  if (node.type === "wait") return `Waits ${duration(node.duration_ms)}`
  return Object.keys(node.values).join(", ")
}

export function edgeText(edge: FlowEdge, loops?: number): string {
  const parts: string[] = []
  if (edge.label) parts.push(edge.label)
  else if (edge.when) parts.push(edge.when.replace(/^output\./, ""))
  else if (edge.on !== "success") parts.push(`on ${edge.on}`)
  if (edge.loop) parts.push(loops ? `${loops} of ${edge.loop.max}` : `max ${edge.loop.max}`)
  return clip(parts.join(", "), 26)
}

export function edgeTitle(edge: FlowEdge): string {
  const when = edge.when ? ` when ${edge.when}` : ""
  const loop = edge.loop ? `, loop at most ${edge.loop.max} times` : ""
  return `${edge.from} to ${edge.to} on ${edge.on}${when}${loop}`
}
