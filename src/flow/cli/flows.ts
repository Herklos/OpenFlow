// `validate`, `list` and `show`.
import { loadDomains, loadFlows } from "../def/index.ts"
import { parseCron } from "../host/cron.ts"
import type { FlowNode, LoadedFlow, Problem } from "../types.ts"
import { CliError, oneLine, parse, projectConfig, projectRoot, type Command } from "./common.ts"

/** What the loader found, and cron expressions it does not read into. */
export function problemsOf(flow: LoadedFlow): Problem[] {
  const cron = (flow.def?.triggers ?? []).flatMap((trigger, i): Problem[] => {
    if (trigger.type !== "schedule" || trigger.cron === undefined) return []
    try { parseCron(trigger.cron) } catch (e) { return [{ path: `triggers.${i}.cron`, message: (e as Error).message, severity: "error" }] }
    return []
  })
  return [...flow.problems, ...cron]
}

export const validate: Command = (context, argv) => {
  const args = parse(argv, {}, 0, 1, "validate [name]")
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const [name] = args.args
  const all = loadFlows(root, config)
  const flows = all.filter((flow) => name === undefined || flow.name === name)
  const domains = loadDomains(root, all).filter((domain) => name === undefined || domain.name === name)
  if (name !== undefined && !flows.length && !domains.length) throw new CliError(`no flow ${name}`)
  let failed = false
  for (const flow of flows) {
    const problems = problemsOf(flow)
    for (const p of problems) context.out(`${flow.file}: ${p.severity}: ${p.path ? `${p.path}: ` : ""}${p.message}`)
    const bad = problems.some((p) => p.severity === "error")
    failed ||= bad
    if (!bad) context.out(`${flow.name}: ok`)
  }
  for (const domain of domains) {
    for (const p of domain.problems) context.out(`${domain.file}: ${p.severity}: ${p.path ? `${p.path}: ` : ""}${p.message}`)
    const bad = domain.problems.some((p) => p.severity === "error")
    failed ||= bad
    if (!bad) context.out(`domain ${domain.name}: ok`)
  }
  if (!flows.length && name === undefined) context.out("no flows in .flows/flows/")
  return failed ? 1 : 0
}

export const list: Command = (context, argv) => {
  parse(argv, {}, 0, 0, "list")
  const root = projectRoot(context.cwd)
  const flows = loadFlows(root, projectConfig(root))
  if (!flows.length) context.out("no flows in .flows/flows/")
  for (const flow of flows) {
    const bad = problemsOf(flow).some((p) => p.severity === "error")
    const about = bad ? "invalid: see openflow validate" : `${flow.def!.nodes.length} nodes  ${oneLine(flow.def!.title ?? "")}`
    context.out(`${flow.name.padEnd(20)} ${about}`.trimEnd())
  }
  return 0
}

function detail(node: FlowNode): string {
  if (node.type === "agent") return [node.provider, node.model, node.isolation === "worktree" ? "worktree" : ""].filter(Boolean).join(" ")
  if (node.type === "script") return oneLine(node.run ?? node.file ?? "", 60)
  if (node.type === "human") return node.options.map((o) => o.id).join("|")
  if (node.type === "flow") return node.flow
  if (node.type === "wait") return `${node.duration_ms}ms`
  return Object.keys(node.values).join(" ")
}

export const show: Command = (context, argv) => {
  const args = parse(argv, {}, 1, 1, "show <flow>")
  const root = projectRoot(context.cwd)
  const flow = loadFlows(root, projectConfig(root)).find((f) => f.name === args.args[0])
  if (!flow) throw new CliError(`no flow ${args.args[0]}`)
  if (!flow.def) throw new CliError(`${flow.name} is invalid: openflow validate ${flow.name}`)
  const def = flow.def
  context.out(`${def.name}${def.title ? `: ${oneLine(def.title)}` : ""}`)
  const inputs = Object.entries(def.inputs)
  if (inputs.length) context.out(`inputs: ${inputs.map(([k, v]) => `${k} (${v.type}${v.required ? ", required" : ""})`).join(", ")}`)
  context.out("nodes:")
  for (const node of def.nodes) context.out(`  ${node.id.padEnd(16)} ${node.type.padEnd(7)} ${detail(node)}${node.for_each ? `  for each ${oneLine(node.for_each.items, 60)}` : ""}`.trimEnd())
  context.out("edges:")
  for (const edge of def.edges) {
    const extra = [edge.on === "success" ? "" : `on ${edge.on}`, edge.when ? `when ${oneLine(edge.when, 80)}` : "", edge.loop ? `loop max ${edge.loop.max}` : ""].filter(Boolean)
    context.out(`  ${edge.from} -> ${edge.to}${extra.length ? `  [${extra.join(", ")}]` : ""}`)
  }
  return 0
}
