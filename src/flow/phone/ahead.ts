// What an answer sets going up to the next person, worked out from the flow and not from what an agent wrote. In doubt it says more, never less.
import { possible } from "../def/auto/due.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { unsafe } from "../rules/effects.ts"
import { callers, flowMap } from "../rules/judge.ts"
import { checkFields } from "../run/exec/human.ts"
import { readRun } from "../run/index.ts"
import type { FlowDef, FlowEdge, FlowNode, HumanRequest, Json } from "../types.ts"

export type Given = { choice: string; note: string; fields: Record<string, Json> }
/** `effect`: a step that sends, publishes, deletes or merges. `then`: steps whose doings nobody can tell. */
export type Ahead = { effect?: string; then?: string }

const UNKNOWN: Ahead = { then: "OpenFlow cannot tell what this sets off." }

/** Loops too: an answer often sends the work round again. */
function walk(def: FlowDef, first: FlowEdge[]): FlowNode[] {
  const asks = new Set(def.nodes.filter((n) => n.type === "human" && !n.on_due).map((n) => n.id))
  const seen = new Set(first.map((e) => e.to))
  for (const id of seen) if (!asks.has(id)) for (const edge of def.edges) if (edge.from === id) seen.add(edge.to)
  return def.nodes.filter((n) => seen.has(n.id))
}

/** A program or an agent does what it was told, which cannot be read off the flow. */
function opaque(flows: Map<string, FlowDef>, node: FlowNode, seen = new Set<string>()): boolean {
  if (node.type === "script" || node.type === "agent" || node.type === "chat") return true
  if (node.type !== "flow" || seen.has(node.flow)) return false
  seen.add(node.flow)
  const def = flows.get(node.flow)
  return !def || def.nodes.some((child) => opaque(flows, child, seen))
}

export function ahead(root: string, at: { run: string; node: string }, request: HumanRequest, given: Given): Ahead {
  const run = readRun(root, at.run)
  const node = run?.def.nodes.find((n) => n.id === at.node)
  if (!run || !node) return UNKNOWN
  const flows = flowMap(loadFlows(root, loadConfig(root).config))
  let edges = run.def.edges.filter((e) => e.from === node.id)
  // Only the one answer of a question is known. Of a list, a proposal or an agent that goes on, any way may be taken.
  if (node.type === "human" && !node.for_each && request.kind === "human") {
    const checked = checkFields(request.fields, given.fields)
    if ("problem" in checked) return UNKNOWN
    const output: Json = { choice: given.choice, note: given.note, fields: checked.fields, by: "you" }
    edges = edges.filter((e) => (e.on === "success" || e.on === "always") && possible(e.when, output, false))
  }
  const next = [...walk(run.def, edges), ...callers(root, { run }).flatMap((c) => walk(c.def, c.def.edges.filter((e) => e.from === c.node)))]
  const effects: string[] = []
  const names = new Set<string>()
  if (request.call) {
    if (given.choice === "allow") effects.push(`This sends the call to "${request.call.connection}" as shown.`)
    names.add(node.id)
  }
  for (const one of next) {
    const why = unsafe(root, flows, one, new Set())
    if (why) effects.push(`This can lead to "${one.id}", which ${why}.`)
    else if (opaque(flows, one)) names.add(one.id)
  }
  const listed = [...names].slice(0, 6).map((id) => `"${id}"`).join(", ") + (names.size > 6 ? " and others" : "")
  return {
    ...(effects.length ? { effect: [...new Set(effects)].slice(0, 5).join(" ") } : {}),
    ...(names.size ? { then: `Programs or agents can go on: ${listed}. OpenFlow cannot tell what they send or change.` } : {}),
  }
}
