// What an answer sets going up to the next person, worked out from the flow and not from what an agent wrote. In doubt it says more, never less.
import { possible } from "../def/auto/due.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { unsafe } from "../rules/effects.ts"
import { callers, flowMap } from "../rules/judge.ts"
import { loadRules, type Rule } from "../rules/load.ts"
import { checkFields } from "../run/exec/human.ts"
import { readRun } from "../run/index.ts"
import type { FlowDef, FlowEdge, FlowNode, HumanRequest, Json } from "../types.ts"

export type Given = { choice: string; note: string; fields: Record<string, Json> }
/** `effect`: a step that sends, publishes, deletes or merges. `then`: steps whose doings nobody can tell. */
export type Ahead = { effect?: string; then?: string }

const UNKNOWN: Ahead = { then: "OpenFlow cannot tell what this sets off." }

/** Up to a question that surely waits for a person: no date, list or rule answers it. Loops too: an answer often sends the work round again. */
function walk(def: FlowDef, first: FlowEdge[], rules: Rule[]): FlowNode[] {
  const asks = new Set(def.nodes.filter((n) => n.type === "human" && !n.on_due && !n.for_each && !rules.some((r) => r.flow === def.name && r.node === n.id)).map((n) => n.id))
  const seen = new Set(first.map((e) => e.to))
  // A question that cannot be asked fails, and the run goes on from there.
  for (const id of seen) for (const edge of def.edges) if (edge.from === id && !(asks.has(id) && edge.on === "success")) seen.add(edge.to)
  return def.nodes.filter((n) => seen.has(n.id))
}

/** What a step makes that another flow can wait for: files, or records of a kind. */
function makes(flows: Map<string, FlowDef>, node: FlowNode, seen = new Set<string>()): string[] {
  if (node.type === "file") return node.action === "read" || node.action === "list" ? [] : ["files"]
  if (node.type === "record") return [node.kind]
  if (node.type !== "flow" || seen.has(node.flow)) return []
  seen.add(node.flow)
  return (flows.get(node.flow)?.nodes ?? []).flatMap((child) => makes(flows, child, seen))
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
  const { rules } = loadRules(root)
  let edges = run.def.edges.filter((e) => e.from === node.id)
  // Only the one answer of a question is known. Of a list, a proposal or an agent that goes on, any way may be taken.
  if (node.type === "human" && !node.for_each && request.kind === "human") {
    const checked = checkFields(request.fields, given.fields)
    if ("problem" in checked) return UNKNOWN
    const output: Json = { choice: given.choice, note: given.note, fields: checked.fields, by: "you" }
    edges = edges.filter((e) => e.on !== "failure" && possible(e.when, output, false))
  }
  const next = [...walk(run.def, edges, rules), ...callers(root, { run }).flatMap((c) => walk(c.def, c.def.edges.filter((e) => e.from === c.node), rules))]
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
  // What it makes, or its end, can start others, whatever they do.
  const made = new Set(next.flatMap((one) => makes(flows, one)))
  const ended = new Set([run.def.name, ...callers(root, { run }).map((c) => c.def.name)])
  const after = [...flows.values()].filter((f) => f.triggers.some((t) => (t.type === "flow" && t.flows.some((name) => ended.has(name))) || (t.type === "files" && made.has("files")) || ((t.type === "occurrence" || t.type === "record") && made.has(t.kind)))).map((f) => `"${f.name}"`)
  const listed = [...names].slice(0, 6).map((id) => `"${id}"`).join(", ") + (names.size > 6 ? " and others" : "")
  return {
    ...(effects.length ? { effect: [...new Set(effects)].slice(0, 5).join(" ") } : {}),
    ...(names.size || after.length ? { then: [
      ...(names.size ? [`Programs or agents can go on: ${listed}. OpenFlow cannot tell what they send or change.`] : []),
      ...(after.length ? [`This run, or its end, can start ${after.slice(0, 6).join(", ")}${after.length > 6 ? " and others" : ""}.`] : []),
    ].join(" ") } : {}),
  }
}
