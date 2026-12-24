import type { FlowDef, FlowEdge } from "../types.ts"

type Graph = Pick<FlowDef, "nodes" | "edges">

export const forwardIn = (def: Graph, id: string): FlowEdge[] => def.edges.filter((edge) => !edge.loop && edge.to === id)

export const out = (def: Graph, id: string): FlowEdge[] => def.edges.filter((edge) => edge.from === id)

export function startNodes(def: Graph): string[] {
  const targets = new Set(def.edges.filter((edge) => !edge.loop).map((edge) => edge.to))
  return def.nodes.filter((node) => !targets.has(node.id)).map((node) => node.id)
}

export function reachable(edges: FlowEdge[], from: Iterable<string>): Set<string> {
  const next = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.loop) continue
    const list = next.get(edge.from)
    if (list) list.push(edge.to)
    else next.set(edge.from, [edge.to])
  }
  const seen = new Set(from)
  for (const id of seen) for (const to of next.get(id) ?? []) seen.add(to)
  return seen
}

export const loopRegion = (def: Graph, target: string): string[] => [...reachable(def.edges, [target])]

/** One cycle made of forward edges, as a list of ids that starts and ends on the same node. */
export function findCycle(ids: string[], next: (id: string) => string[]): string[] | undefined {
  const state = new Map<string, "open" | "done">()
  for (const root of ids) {
    if (state.has(root)) continue
    const stack = [{ id: root, todo: [...next(root)] }]
    state.set(root, "open")
    while (stack.length) {
      const frame = stack[stack.length - 1]!
      const to = frame.todo.shift()
      if (to === undefined) {
        state.set(frame.id, "done")
        stack.pop()
      } else if (state.get(to) === "open") {
        return [...stack.slice(stack.findIndex((f) => f.id === to)).map((f) => f.id), to]
      } else if (!state.has(to)) {
        state.set(to, "open")
        stack.push({ id: to, todo: [...next(to)] })
      }
    }
  }
  return undefined
}
