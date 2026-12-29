// What `retry` would do, before it does it: the nodes it resets, and the writes among them that left once already.
import { forwardIn, loopRegion } from "../../def/index.ts"
import type { FlowNode, Json, RunState } from "../../types.ts"

export type RetryPlan = { reset: string[]; forced: string[] } | { error: "no_node" | "unknown_node" | "not_reached"; message: string }

function retryTargets(run: RunState, node?: string): string[] {
  if (node) return [node]
  if (run.error?.node) return [run.error.node]
  const found = run.def.nodes.map((n) => n.id).filter((id) => run.nodes[id]!.status === "failed" || run.nodes[id]!.status === "cancelled")
  // A run that went past failed items (`allow_failed`) retries the nodes that have them.
  return found.length ? found : run.def.nodes.map((n) => n.id).filter((id) => run.nodes[id]!.failed?.length)
}

export function retryPlan(run: RunState, node?: string): RetryPlan {
  const targets = retryTargets(run, node)
  if (!targets.length) return { error: "no_node", message: `run ${run.id} has no failed node: name the node to retry from` }
  const unknown = targets.find((id) => !Object.hasOwn(run.nodes, id))
  if (unknown) return { error: "unknown_node", message: `no node "${unknown}" in ${run.id}` }
  const unreached = targets.find((id) => run.nodes[id]!.visit === 0 && forwardIn(run.def, id).some((e) => run.edges[e.id]!.status === "pending"))
  if (unreached) return { error: "not_reached", message: `the run never got to "${unreached}"` }
  // Work that the end of the run cut off, or left failed with nowhere to go, would block joins for ever.
  const stuck = run.def.nodes.map((n) => n.id).filter((id) => {
    const state = run.nodes[id]!.status
    const handled = run.def.edges.some((e) => e.from === id && run.edges[e.id]!.status === "taken")
    return state === "cancelled" || (state === "failed" && !handled)
  })
  const reset = [...new Set([...targets, ...stuck].flatMap((id) => [id, ...loopRegion(run.def, id)]))]
  const downstream = new Set(targets.flatMap((id) => loopRegion(run.def, id).filter((other) => other !== id)))
  return { reset, forced: targets.filter((id) => !downstream.has(id)) }
}

/** The step whose refused answer a person can take: a read-only agent that answered while files of the checkout changed. */
export function acceptable(run: RunState, name = run.error?.node): { accept: string } | { error: string } {
  const node = run.def.nodes.find((n) => n.id === name)
  const last = name === undefined ? undefined : run.nodes[name]
  if (!node || last?.error?.code !== "wrote_files" || last.output === undefined || last.output === null) return { error: `${name === undefined ? `run ${run.id}` : `"${name}"`} has no refused answer to accept: only a read-only step that failed since files changed while it ran has one` }
  if (node.for_each || (node.type === "agent" && (node.artifacts || node.proposals))) return { error: `"${node.id}" has several answers or files to collect: retry it` }
  return { accept: node.id }
}

export type Resend = { run: string; node: string; index?: number; request: string }

const request = (node: FlowNode) => node.type === "http" ? `${node.method} ${node.connection ? `${node.connection} ` : ""}${node.url}` : node.type === "tool" ? `${node.connection} ${node.tool}` : node.type === "agent" && node.connections ? `whatever its agent writes through ${node.connections.map((c) => c.name).join(", ")}` : node.type

/** The sent writes of one node that run again. `all`: the items that succeeded are not kept. */
function again(run: RunState, node: FlowNode, all: boolean): Resend[] {
  const state = run.nodes[node.id]!
  // A fan-out that left items undone keeps the ones that succeeded.
  const keeps = !all && !!state.items && state.items.done < state.items.total - (state.items.skipped ?? 0)
  return (state.sent ?? []).filter((s) => !(keeps && s.ok))
    .map((s) => ({ run: run.id, node: node.id, ...(s.index === undefined ? {} : { index: s.index }), request: request(node) }))
}

/** Subflows of a node that runs again start as new runs, so everything they sent is sent again. */
function below(read: (id: string) => RunState | undefined, run: RunState, node: FlowNode, all: boolean, depth: number): Resend[] {
  if (node.type !== "flow" || depth > 10) return []
  const state = run.nodes[node.id]!
  const keeps = !all && !!state.items && state.items.done < state.items.total - (state.items.skipped ?? 0)
  return state.children.flatMap((id) => {
    const child = id ? read(id) : undefined
    if (!child || (keeps && child.status === "succeeded")) return []
    return child.def.nodes.flatMap((n) => [...again(child, n, true), ...below(read, child, n, true, depth + 1)])
  })
}

export function resends(read: (id: string) => RunState | undefined, run: RunState, reset: string[], all: boolean): (Resend & { [key: string]: Json })[] {
  return run.def.nodes.filter((n) => reset.includes(n.id)).flatMap((n) => [...again(run, n, all), ...below(read, run, n, all, 0)]) as (Resend & { [key: string]: Json })[]
}

export const resendLine = (w: Resend) => `${w.node}${w.index === undefined ? "" : `[${w.index}]`}: ${w.request}`

export function resendMessage(writes: Resend[]): string {
  const lines = writes.slice(0, 10).map(resendLine)
  if (writes.length > 10) lines.push(`and ${writes.length - 10} more`)
  return `this retry sends ${writes.length === 1 ? "a write" : `${writes.length} writes`} again that the run already sent (${lines.join("; ")}). Check what the service did with ${writes.length === 1 ? "it" : "them"}, then say that they may be sent again`
}
