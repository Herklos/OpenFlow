// Nobody decided when a due date passes, so `on_due` may not lead to a write or a merge.
import { evaluate } from "../expr-eval.ts"
import { references } from "../expr-parse.ts"
import { reachable } from "../graph.ts"
import { isTemplated } from "../spec.ts"
import type { FlowDef, FlowNode, HumanNode, Json } from "../../types.ts"
import { movesBranch } from "./warnings.ts"

/** Whether the edge can be taken when `on_due` answers. Reading anything but the answer, it might. */
function possible(when: string | undefined, output: Json, unknown: "nothing" | "fields" | "all"): boolean {
  if (!when) return true
  try {
    // A templated default is not known yet, so a condition on the fields might hold.
    if (references(when).some((ref) => ref.split(".")[0] !== "output" || (unknown === "all" ? ref !== "output.choice" : unknown === "fields" && (ref === "output" || ref.startsWith("output.fields"))))) return true
    return !!evaluate(when, { output })
  } catch {
    return true
  }
}

/** What a node does that cannot be left to a timer or a rule. */
export function risk(root: string, flows: Map<string, FlowDef>, node: FlowNode, seen: Set<string>): string | undefined {
  if (node.type === "http" && node.method !== "GET" && node.method !== "HEAD") return `writes (${node.method})`
  if (node.type === "tool" && node.effect !== "read") return `writes (tool ${node.tool})`
  if (node.type === "record" && (node.action === "delete" || node.action === "merge")) return "deletes a record"
  if (node.type === "script" && movesBranch(root, node)) return "commits, merges or pushes"
  if (node.type !== "flow" || seen.has(node.flow)) return
  seen.add(node.flow)
  for (const child of flows.get(node.flow)?.nodes ?? []) {
    const found = risk(root, flows, child, seen)
    if (found) return `runs "${node.flow}", where "${child.id}" ${found}`
  }
}

/** The nodes an answer would set going by itself, up to the next person. Of one a person gives only the choice is known. */
export function follows(def: FlowDef, node: HumanNode, choice = node.on_due!, by = "due"): FlowNode[] {
  const fields = Object.fromEntries(Object.entries(node.fields).flatMap(([name, spec]) => (spec.default === undefined || isTemplated(spec.default) ? [] : [[name, spec.default]])))
  const unknown = by === "you" ? "all" : Object.values(node.fields).some((spec) => isTemplated(spec.default)) ? "fields" : "nothing"
  const output: Json = { choice, note: "", fields, by }
  const first = def.edges.filter((e) => e.from === node.id && (e.on === "success" || e.on === "always") && possible(e.when, output, unknown))
  const asks = new Set(def.nodes.filter((n) => n.type === "human" && !n.on_due).map((n) => n.id))
  const ids = reachable(def.edges.filter((e) => !asks.has(e.from)), first.map((e) => e.to))
  return def.nodes.filter((n) => ids.has(n.id))
}

export function dueProblems(root: string, flows: Map<string, FlowDef>, def: FlowDef): { path: string; message: string }[] {
  return def.nodes.flatMap((node) => {
    if (node.type !== "human" || !node.on_due) return []
    for (const next of follows(def, node)) {
      const found = risk(root, flows, next, new Set())
      if (found) return [{ path: `nodes.${node.id}.on_due`, message: `"${node.on_due}" leads to "${next.id}", which ${found}: a person has to choose it` }]
    }
    return []
  })
}
