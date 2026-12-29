// The name of a step in a run with its subflows, as the output of `run` prints it: `spec/approve` is `approve` of the flow that `spec` calls.
import type { Host, Live, Position } from "../run/live.ts"
import type { FlowDef, FlowNode, RunState } from "../types.ts"

export type Place = { path: string; index?: number }

export function pathOf(read: (id: string) => RunState | undefined, run: Pick<RunState, "parent"> | undefined, node: string): string {
  let path = node
  for (let at = run?.parent; at; at = read(at.run)?.parent) path = `${at.node}/${path}`
  return path
}

export const placeOf = (host: Host, live: Live, at: Position): Place => ({ path: pathOf((id) => host.lookup(id), live.fold.run, at.node), ...(at.index === undefined ? {} : { index: at.index }) })

/** Every step a run can come to, each with its path. A flow that calls itself is entered once. */
export function steps(flows: ReadonlyMap<string, FlowDef>, flow: string, before = "", through: string[] = []): { path: string; node: FlowNode }[] {
  const def = flows.get(flow)
  if (!def || through.includes(flow)) return []
  return def.nodes.flatMap((node) => [{ path: before + node.id, node }, ...(node.type === "flow" ? steps(flows, node.flow, `${before}${node.id}/`, [...through, flow]) : [])])
}

/** The answers that can stand for a step, the one that names it best first. */
const namesOf = (path: string) => path.split("/").map((_, i, all) => all.slice(i).join("/"))

export const answerName = (given: { has(name: string): boolean }, path: string) => namesOf(path).find((name) => given.has(name))
export const suffixes = (paths: string[]) => [...new Set(paths.flatMap(namesOf))]
