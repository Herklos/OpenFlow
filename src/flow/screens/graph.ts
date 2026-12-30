import type { LoadedFlow, Screen } from "../types.ts"
import type { DomainGraphEdge, DomainGraphNode, FlowGraphNode } from "../web/contract.ts"
import { cut, DONE, type Report, type ScreenData } from "./data.ts"
import { handings } from "./handing.ts"

function flowGraph(data: ScreenData, name: string, report: Report) {
  const def = data.flows.find((flow) => flow.name === name)?.def
  if (!def) report.add("flow", `flow "${name}" does not load: openflow validate ${name}`)
  const counts = new Map<string, FlowGraphNode["runs"]>()
  const of = (node: string) => counts.get(node) ?? counts.set(node, { active: 0, waiting: 0, failed: 0 }).get(node)!
  for (const run of data.runs) {
    if (run.flow !== name) continue
    if (!DONE.has(run.status)) for (const node of run.active) of(node).active++
    if (run.status === "failed" && run.error?.node) of(run.error.node).failed++
  }
  for (const need of data.needs()) if (need.flow === name) of(need.node).waiting++
  return {
    type: "graph" as const, level: "flow" as const, flow: name,
    nodes: (def?.nodes ?? []).map((node): FlowGraphNode => ({
      id: node.id, type: node.type, title: node.title, flow: node.type === "flow" ? node.flow : undefined, ui: node.ui, runs: of(node.id),
    })),
    edges: (def?.edges ?? []).map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, on: edge.on, when: edge.when === undefined ? undefined : cut(edge.when), label: edge.label, loop: edge.loop?.max })),
  }
}

/** Subflow calls and flow triggers out of `flow`, as far as its definition tells. */
function links(flow: LoadedFlow): Omit<DomainGraphEdge, "count">[] {
  const calls = (flow.def?.nodes ?? []).flatMap((node) => (node.type === "flow" ? [{ from: flow.name, to: node.flow, kind: "call" as const }] : []))
  const triggers = (flow.def?.triggers ?? []).flatMap((trigger) => (trigger.type === "flow" ? trigger.flows.map((from) => ({ from, to: flow.name, kind: "trigger" as const, on: trigger.on })) : []))
  return [...calls, ...triggers]
}

function domainGraph(data: ScreenData, scope: ReadonlySet<string>) {
  const edges = new Map<string, DomainGraphEdge>()
  for (const flow of data.flows) {
    for (const link of links(flow)) {
      // A call leaves a member; a trigger touches one at either end.
      if (link.kind === "call" ? !scope.has(link.from) : !scope.has(link.from) && !scope.has(link.to)) continue
      edges.set(`${link.kind}:${link.from}>${link.to}`, { ...link, count: 0 })
    }
  }
  for (const { from, to, records } of handings(data.flows)) {
    if (scope.has(from) || scope.has(to)) edges.set(`record:${from}>${to}`, { from, to, kind: "record", records, count: 0 })
  }
  for (const run of data.runs) {
    const parent = run.parent && data.byId.get(run.parent.run)
    if (parent) {
      const edge = edges.get(`call:${parent.flow}>${run.flow}`)
      if (edge) edge.count++
    }
    if (run.trigger !== "flow" && run.trigger !== "record") continue
    const cause = data.run(run.id)?.cause
    const source = cause && data.byId.get(cause.run)
    const edge = source && edges.get(`${run.trigger === "flow" ? "trigger" : "record"}:${source.flow}>${run.flow}`)
    if (edge) edge.count++
  }
  const names = new Set([...scope, ...[...edges.values()].flatMap((edge) => [edge.from, edge.to])])
  const nodes = [...names].map((name): DomainGraphNode => {
    const flow = data.flows.find((f) => f.name === name)
    const own = data.runs.filter((run) => run.flow === name)
    const count = (...status: string[]) => own.filter((run) => status.includes(run.status)).length
    return {
      id: name, title: flow?.def?.title, valid: !!flow?.def, external: !scope.has(name),
      runs: { total: own.length, active: count("queued", "running", "paused"), waiting: count("waiting"), succeeded: count("succeeded"), failed: count("failed") },
    }
  })
  return { type: "graph" as const, level: "domain" as const, nodes, edges: [...edges.values()] }
}

export function graph(data: ScreenData, screen: Screen & { type: "graph" }, owner: { kind: "flow" | "domain"; name: string }, scope: ReadonlySet<string>, report: Report) {
  const flow = screen.flow ?? (owner.kind === "flow" ? owner.name : undefined)
  return flow === undefined ? domainGraph(data, scope) : flowGraph(data, flow, report)
}
