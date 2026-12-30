import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { holdingKinds } from "../records/kinds.ts"
import { zoneFlows } from "../time/domains.ts"
import type { FlowsConfig, LoadedFlow, SubflowNode } from "../types.ts"
import { dueProblems } from "./auto/due.ts"
import { didYouMean } from "./functions/suggest.ts"
import { findCycle } from "./graph.ts"
import { parseSource, type Parsed } from "./parse.ts"

function crossCheck(root: string, all: Map<string, Parsed>): void {
  const calls = (name: string): SubflowNode[] => (all.get(name)?.nodes ?? []).filter((node): node is SubflowNode => node.type === "flow")
  const next = (name: string) => calls(name).map((node) => node.flow).filter((flow) => all.has(flow))
  for (const [name, parsed] of all) {
    const report = (path: string, message: string) => parsed.flow.problems.push({ path, message, severity: "error", ...parsed.locate?.(path) })
    for (const node of calls(name)) {
      const target = all.get(node.flow)
      if (!target) continue
      // parseFlow reports a flow that calls itself.
      const cycle = node.flow === name ? undefined : findCycle([node.flow], (id) => (id === name ? [node.flow] : next(id)))
      if (cycle?.includes(name)) report(`nodes.${node.id}.flow`, `subflow cycle: ${cycle.join(" -> ")}`)
      if (!target.inputs) continue
      for (const key of Object.keys(node.inputs)) {
        if (!Object.hasOwn(target.inputs, key)) report(`nodes.${node.id}.inputs.${key}`, `flow "${node.flow}" has no input "${key}"${didYouMean(key, Object.keys(target.inputs))}`)
      }
      for (const [key, spec] of Object.entries(target.inputs)) {
        if (spec.required && spec.default === undefined && !Object.hasOwn(node.inputs, key)) {
          report(`nodes.${node.id}.inputs.${key}`, `flow "${node.flow}" requires input "${key}"`)
        }
      }
    }
  }
  for (const { flow } of all.values()) {
    for (const [i, trigger] of (flow.def?.triggers ?? []).entries()) {
      if (trigger.type !== "flow") continue
      for (const name of trigger.flows.filter((name) => !all.has(name))) flow.problems.push({ path: `triggers.${i}.flows`, message: `unknown flow "${name}"${didYouMean(name, [...all.keys()])}`, severity: "error" })
    }
  }
  const defs = new Map([...all].flatMap(([name, { flow }]) => (flow.def ? [[name, flow.def] as const] : [])))
  for (const [name, def] of defs) {
    const { flow, locate } = all.get(name)!
    for (const found of dueProblems(root, defs, def)) flow.problems.push({ ...found, severity: "error", ...locate?.(found.path) })
  }
  for (const { flow } of all.values()) if (flow.problems.some((problem) => problem.severity === "error")) delete flow.def
}

/** `draft` is a flow text not yet saved: it is read in place of its file. */
export const loadFlows = (root: string, config: FlowsConfig, draft?: { name: string; source: string }): LoadedFlow[] =>
  holdingKinds(() => readFlows(root, config, draft))

function readFlows(root: string, config: FlowsConfig, draft?: { name: string; source: string }): LoadedFlow[] {
  const dir = join(root, ".flows", "flows")
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".yaml"))
  } catch { /* no flows yet */ }
  const flowNames = [...new Set([...files.map((file) => file.slice(0, -".yaml".length)), ...(draft ? [draft.name] : [])])].sort()
  const all = new Map(flowNames.map((name): [string, Parsed] => {
    try {
      const source = name === draft?.name ? draft.source : readFileSync(join(dir, `${name}.yaml`), "utf8")
      return [name, parseSource(source, name, { root, config, flowNames })]
    } catch (error) {
      const problem = { path: "", message: `cannot read the file: ${(error as Error).message}`, severity: "error" as const }
      return [name, { flow: { name, file: `.flows/flows/${name}.yaml`, problems: [problem], hash: "" }, nodes: [] }]
    }
  }))
  crossCheck(root, all)
  const flows = [...all.values()].map((parsed) => parsed.flow)
  zoneFlows(root, flows)
  return flows
}

export const loadFlow = (root: string, config: FlowsConfig, name: string): LoadedFlow | undefined => loadFlows(root, config).find((flow) => flow.name === name)
