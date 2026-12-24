// Server problems, placed on the step, edge or field they belong to.
import type { Problem } from "../../../../../src/flow/types.ts"
import { isRaw } from "./doc.ts"
import { edgeList } from "./edges.ts"
import type { Model } from "./graph.ts"

export type Placed = {
  /** By step id and by edge id, as the stage wants them. */
  marks: Record<string, Problem[]>
  /** Those that belong to no step or edge. */
  flow: Problem[]
}

export function place(problems: Problem[], model: Model | undefined): Placed {
  const out: Placed = { marks: {}, flow: [] }
  const ids = model?.nodes.map((n) => n.id) ?? []
  const listed = model && Array.isArray(model.data.nodes) ? model.data.nodes.map((n) => (isRaw(n) ? String(n.id) : "")) : undefined
  const edges = model ? edgeList(model.data.edges, new Set(ids)) : []
  const mark = (id: string, problem: Problem) => (out.marks[id] ??= []).push(problem)
  for (const problem of problems) {
    const [head, second = ""] = problem.path.split(".")
    if (head === "nodes" && second) {
      const id = listed && /^\d+$/.test(second) ? listed[Number(second)]! : second
      if (ids.includes(id)) mark(id, problem)
      else out.flow.push(problem)
    } else if (head === "edges") {
      const loop = /loop edge (\S+):/.exec(problem.message)?.[1]
      const hit = second ? edges.filter((e) => e.item === Number(second)) : edges.filter((e) => e.id === loop)
      if (hit.length) for (const edge of hit) mark(edge.id, problem)
      else out.flow.push(problem)
    } else out.flow.push(problem)
  }
  return out
}

/** The problems of one field: `path` is the dotted path inside the step or the flow. */
export function at(problems: Problem[] | undefined, id: string | undefined, path: string): Problem[] {
  return (problems ?? []).filter((problem) => {
    const own = id === undefined ? problem.path : problem.path.split(".").slice(2).join(".")
    return own === path || own.startsWith(`${path}.`)
  })
}
