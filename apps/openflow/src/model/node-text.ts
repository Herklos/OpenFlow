import { plainName } from "../data/format.ts"
import type { FlowEdge, FlowNode, Json, NodeState, WaitFor } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { clip, duration } from "./format.ts"

/** The engine numbers items from 0, as `--index` does. The page names them, so it leaves the number out. */
export const errorText = (error: { code: string; message: string }): string => (error.code === "items_failed" ? error.message.replace(/; item \d+:/, ",") : error.message)

/** A step without a title is named by its id, in words: `no_criteria` reads "No criteria". */
export const nodeTitle = (node: Pick<FlowNode, "id" | "title">): string => node.title ?? plainName(node.id)

export const TYPE_NAMES: Record<FlowNode["type"], string> = { agent: "Agent", script: "Script", human: "Person", flow: "Flow", set: "Set values", wait: "Wait", http: "Web request", tool: "Tool", record: "Record", file: "File", search: "Search", chat: "Conversation" }

const awaited = (it: WaitFor): string => ("record" in it ? `a record${it.record.kind ? ` of ${it.record.kind}` : ""}` : "check" in it ? `an answer of ${it.check.connection || "a service"}` : `a file in ${it.files.paths.join(", ")}`)

const recordDetail = (action: string, kind: string): string => `${action.replace(/^./, (c) => c.toUpperCase())} ${kind}`.trim()

/** The one line under a node title: what will do the work. `unknown`: it ran on a command that is not told the model. */
export function nodeDetail(node: FlowNode, model?: string, unknown?: boolean): string {
  if (node.type === "agent" || node.type === "chat") {
    if (unknown) return `${node.provider}, model not known`
    const used = model ?? node.model
    if (!used) return node.provider
    return used.startsWith(`${node.provider}/`) ? used : `${used} via ${node.provider}`
  }
  if (node.type === "script") return (node.run ?? node.file ?? "").split("\n")[0] ?? ""
  if (node.type === "human") return node.prompt.split("\n")[0] ?? ""
  if (node.type === "flow") return `Runs ${node.flow}`
  if (node.type === "wait" && node.for) return `Waits for ${awaited(node.for)}`
  if (node.type === "wait") return node.until ? `Waits until ${node.until}` : `Waits ${duration(node.duration_ms ?? 0)}`
  if (node.type === "http") return `${node.method} ${node.url}`
  if (node.type === "tool") return `${node.tool} on ${node.connection}`
  if (node.type === "record") return recordDetail(node.action, node.kind)
  if (node.type === "search") return `Search ${node.in.join(", ")}`
  if (node.type === "file") return `${node.action.replace(/^./, (c) => c.toUpperCase())} ${node.path ?? node.glob ?? ""}`.trim()
  return Object.keys(node.values).join(", ")
}

/** The short line on a stop: the model, the flow or the wait. The type alone when there is nothing shorter. */
export function stopDetail(node: FlowNode, model?: string, unknown?: boolean): string {
  if (node.type === "agent") {
    if (unknown) return node.provider
    const used = model ?? node.model
    return used ? used.slice(used.lastIndexOf("/") + 1) : "Agent"
  }
  if (node.type === "flow") return `Flow ${node.flow}`
  if (node.type === "wait" && node.for) return `Wait for ${awaited(node.for)}`
  if (node.type === "wait") return node.until ? "Wait until" : `Wait ${duration(node.duration_ms ?? 0)}`
  if (node.type === "tool") return node.tool
  if (node.type === "record") return recordDetail(node.action, node.kind)
  return TYPE_NAMES[node.type]
}

/** A condition said shortly: `output.verdict == 'accept'` reads "accept". */
function condition(when: string): string {
  const equals = /^(?:nodes\.[\w-]+\.)?output\.[\w.]+\s*==\s*(['"])([^'"]*)\1$/.exec(when.trim())
  if (equals) return equals[2]!
  return when.trim().replace(/^output\./, "")
}

/** What an edge's track says: its condition and, for a loop, how often it may be taken. */
export function edgeText(edge: FlowEdge, loops?: number): string {
  const parts: string[] = []
  if (edge.label) parts.push(edge.label)
  else if (edge.when) parts.push(condition(edge.when))
  else if (edge.on === "failure") parts.push("failed")
  else if (edge.on === "exhausted") parts.push("out of tries")
  else if (edge.on === "always") parts.push("always")
  if (edge.loop) parts.push(loops ? `${loops} of ${edge.loop.max}` : `max ${edge.loop.max}`)
  return clip(parts.join(", "), 32)
}

export function edgeTitle(edge: FlowEdge): string {
  const when = edge.when ? ` when ${edge.when}` : ""
  const loop = edge.loop ? `, loop at most ${edge.loop.max} times` : ""
  return `${edge.from} to ${edge.to} on ${edge.on}${when}${loop}`
}

/** The label of what a person chose, from the output of their step. Undefined for every other step. */
export function choiceLabel(node: FlowNode, output: Json | undefined): string | undefined {
  if (node.type !== "human" && node.type !== "chat" || !output || typeof output !== "object" || Array.isArray(output) || typeof output.choice !== "string") return
  const { choice } = output
  return node.options.find((o) => o.id === choice)?.label ?? choice
}

/** One of the parts a step works in: a proposal by its letter, who picks among them, or an item. */
export function partName(index: number, state?: { proposals?: NodeState["proposals"] }): string {
  if (!state?.proposals) return `item ${index + 1}`
  const found = state.proposals.find((p) => p.index === index)
  return found ? `proposal ${found.id}` : "the pick"
}

/** `, item 3` after the name of the step a question is about. Picking a proposal is about the whole step. */
export const needItem = (need: Pick<NeedItem, "index" | "request">): string => (need.index === undefined || need.request.picking ? "" : `, item ${need.index + 1}`)

/** What a request is about, in its own first words. Rows of the same step are told apart by it, not by a number. */
export function needAbout(need: Pick<NeedItem, "request">): string {
  const line = need.request.prompt.split("\n").map((l) => l.replace(/^\s*(#+|[-*>]|\d+\.)\s+/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]+|\b__|__\b/g, "").trim()).find(Boolean) ?? ""
  return clip(line, 120)
}

/** The other items of the same step that wait with the same choices. A write to allow is read one by one, and so are conversations and proposals. */
export function alikeNeeds(need: NeedItem, needs: NeedItem[]): NeedItem[] {
  const { request } = need
  if (need.index === undefined || request.kind === "tool" || request.chat || request.picking) return []
  const choices = (n: NeedItem) => JSON.stringify([n.request.kind, n.request.options.map((o) => o.id), Object.keys(n.request.fields)])
  return needs.filter((n) => n.run === need.run && n.node === need.node && n.index !== need.index && choices(n) === choices(need))
}
