// What an answer sets going without a person: a rule needs `allow_writes` for anything that reaches outside.
import { follows, risk, type Given } from "../def/auto/due.ts"
import { reachable } from "../def/graph.ts"
import type { FlowDef, FlowNode, HumanNode } from "../types.ts"

export type Caller = { def: FlowDef; node: string }

function unsafe(root: string, flows: Map<string, FlowDef>, node: FlowNode, seen: Set<string>): string | undefined {
  if (node.type === "flow") {
    if (seen.has(node.flow)) return
    seen.add(node.flow)
    for (const child of flows.get(node.flow)?.nodes ?? []) {
      const found = unsafe(root, flows, child, seen)
      if (found) return `runs "${node.flow}", where "${child.id}" ${found}`
    }
    return
  }
  const found = risk(root, flows, node, new Set())
  if (found) return found
  if (node.type === "script" && node.sandbox === false) return "runs a script outside the sandbox"
  const connections = (node as { connections?: unknown }).connections
  if (Array.isArray(connections) && connections.some((c) => (c as { write?: string } | null)?.write === "allow")) return "writes through a connection"
}

/** What a subflow hands back goes on in the flow that called it, up to the next person there. */
function afterCall({ def, node }: Caller): FlowNode[] {
  const asks = new Set(def.nodes.filter((n) => n.type === "human" && !n.on_due).map((n) => n.id))
  const ids = reachable(def.edges.filter((e) => !asks.has(e.from)), def.edges.filter((e) => e.from === node).map((e) => e.to))
  return def.nodes.filter((n) => ids.has(n.id))
}

/** Every place a flow is called from, and where those are called from. */
export function callersOf(flows: Map<string, FlowDef>, name: string, seen = new Set<string>()): Caller[] {
  if (seen.has(name)) return []
  seen.add(name)
  return [...flows.values()].flatMap((def) => def.nodes.filter((n) => n.type === "flow" && n.flow === name)
    .flatMap((n) => [{ def, node: n.id }, ...callersOf(flows, def.name, seen)]))
}

/** Why choosing `choice` can lead to a write, or undefined. */
export function writeAfter(root: string, flows: Map<string, FlowDef>, def: FlowDef, node: HumanNode, choice: string, callers: Caller[], by = "rule", given?: Given): string | undefined {
  for (const next of [...follows(def, node, choice, by, given), ...callers.flatMap(afterCall)]) {
    const found = unsafe(root, flows, next, new Set())
    if (found) return `leads to "${next.id}", which ${found}`
  }
}
