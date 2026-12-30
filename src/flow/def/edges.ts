import type { EdgeOn, FlowEdge, FlowNode, Json } from "../types.ts"
import { at, didYouMean, knownKeys, type Problems, Reader } from "./check.ts"
import { isObject } from "./expr-eval.ts"
import { findCycle, reachable, startNodes } from "./graph.ts"
import { checkExpression, type RefContext } from "./refs.ts"
import { ownsTree } from "../trees/parse.ts"

export function parseEdges(ctx: RefContext, raw: Json | undefined): FlowEdge[] {
  const { problems } = ctx
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    problems.error("edges", "must be a list")
    return []
  }
  const edges: FlowEdge[] = []
  const counts = new Map<string, number>()
  const add = (path: string, from: string, to: string, rest: Omit<FlowEdge, "id" | "from" | "to">) => {
    let known = true
    for (const id of [from, to]) {
      if (!ctx.nodes.has(id)) {
        problems.error(path, `edge to unknown node "${id}"${didYouMean(id, [...ctx.nodes])}`)
        known = false
      }
    }
    if (!known) return
    const pair = `${from}->${to}`
    const n = (counts.get(pair) ?? 0) + 1
    counts.set(pair, n)
    edges.push({ id: n === 1 ? pair : `${pair}#${n}`, from, to, ...rest })
  }
  raw.forEach((item, i) => {
    const path = `edges.${i}`
    if (typeof item === "string") {
      const chain = item.split("->").map((part) => part.trim())
      if (chain.length < 2 || chain.some((part) => !part)) return problems.error(path, 'write an edge as "a -> b"')
      for (let j = 1; j < chain.length; j++) add(path, chain[j - 1]!, chain[j]!, { on: "success" })
      return
    }
    if (!isObject(item)) return problems.error(path, 'must be "a -> b" or a map with from and to')
    knownKeys(problems, path, item, ["from", "to", "on", "when", "label", "loop"])
    const reader = new Reader(problems, path, item)
    const from = reader.string("from")
    const to = reader.string("to")
    const on: EdgeOn = reader.oneOf("on", ["success", "failure", "always", "exhausted"] as const) ?? "success"
    const rest: Omit<FlowEdge, "id" | "from" | "to"> = { on }
    const when = reader.string("when")
    if (when !== undefined) {
      checkExpression(ctx, at(path, "when"), when, { edge: true })
      rest.when = when
    }
    const label = reader.string("label")
    if (label !== undefined) rest.label = label
    const loop = reader.get("loop")
    if (loop !== undefined) {
      const where = at(path, "loop")
      let max: number | undefined
      let renew: boolean | undefined
      if (isObject(loop)) {
        knownKeys(problems, where, loop, ["max", "renew"])
        const inner = new Reader(problems, where, loop)
        max = inner.int("max", 1)
        renew = inner.boolean("renew")
        if (loop.max === undefined) problems.error(at(where, "max"), "is required")
      } else max = reader.int("loop", 1)
      rest.loop = { max: max ?? 1, ...(renew ? { renew } : {}) }
    }
    if (from === undefined || to === undefined) return problems.error(path, "needs from and to")
    add(path, from, to, rest)
  })
  return edges
}

export function checkStructure(problems: Problems, nodes: FlowNode[], edges: FlowEdge[]): void {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const forward = new Map<string, string[]>(nodes.map((node) => [node.id, []]))
  for (const edge of edges) if (!edge.loop) forward.get(edge.from)?.push(edge.to)

  const cycle = findCycle([...byId.keys()], (id) => forward.get(id) ?? [])
  if (cycle) problems.error("edges", `a cycle needs a loop edge: ${cycle.join(" -> ")}`)
  const starts = startNodes({ nodes, edges })
  if (nodes.length && !starts.length) problems.error("edges", "no start node: every node has an incoming forward edge")

  edges.forEach((edge) => {
    if (edge.loop && !reachable(edges, [edge.to]).has(edge.from)) {
      problems.error("edges", `loop edge ${edge.id}: "${edge.to}" is not an ancestor of "${edge.from}"`)
    }
  })

  // An `exhausted` edge only fires when its source has a loop edge.
  const looping = new Set(edges.filter((edge) => edge.loop).map((edge) => edge.from))
  const live = reachable(edges.filter((edge) => edge.on !== "exhausted" || looping.has(edge.from)), starts)
  for (const node of nodes) if (!live.has(node.id)) problems.warn(`nodes.${node.id}`, "is never reached")

  const isolated = (id: string, seen: Set<string>): boolean => {
    const node = byId.get(id)
    if (!node || seen.has(id)) return false
    seen.add(id)
    if (ownsTree(node)) return true
    return "worktree_of" in node && node.worktree_of !== undefined && isolated(node.worktree_of, seen)
  }
  for (const node of nodes) {
    if ("worktree_of" in node && node.worktree_of !== undefined) {
      const path = `nodes.${node.id}.worktree_of`
      if (!byId.has(node.worktree_of)) problems.error(path, `unknown node "${node.worktree_of}"${didYouMean(node.worktree_of, [...byId.keys()])}`)
      else if (!isolated(node.worktree_of, new Set([node.id]))) problems.error(path, `"${node.worktree_of}" has no worktree`)
      if (ownsTree(node)) problems.error(path, `cannot be combined with ${"worktree" in node && node.worktree ? "`worktree`" : "isolation: worktree"}`)
    }
    if ("access" in node && (node.access === "none" || typeof node.access === "object")) {
      const path = `nodes.${node.id}.access`
      const none = node.access === "none"
      const has = none ? "none leaves the agent without tools" : "files leaves the agent no tool but reading"
      if (node.connections?.length) problems.error(path, `${has}, and \`connections\` are tools`)
      // One that only reads can read what another node wrote in its worktree.
      if (("isolation" in node && node.isolation === "worktree") || (none && node.worktree_of !== undefined)) problems.error(path, `${has}, so it can do nothing with a worktree`)
    }
    if (node.type !== "agent") continue
    for (const other of node.independent_of) {
      const path = `nodes.${node.id}.independent_of`
      if (!byId.has(other)) problems.error(path, `unknown node "${other}"${didYouMean(other, [...byId.keys()])}`)
      else if (other === node.id || byId.get(other)!.type !== "agent") problems.error(path, `"${other}" must be another agent node`)
    }
  }
}
