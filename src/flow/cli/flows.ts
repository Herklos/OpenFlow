// `validate`, `list`, `show` and `new`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { locate } from "../def/check.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import { parseCron } from "../host/cron.ts"
import { listRuns } from "../run/index.ts"
import type { FlowDef, FlowNode, LoadedFlow, Problem, Trigger } from "../types.ts"
import { CliError, formatProblem, oneLine, parse, pickFlow, projectConfig, projectRoot, span, USAGE, type Command } from "./common.ts"

/** What the loader found, and cron expressions it does not read into. */
export function problemsOf(root: string, flow: LoadedFlow): Problem[] {
  const cron = (flow.def?.triggers ?? []).flatMap((trigger, i): Problem[] => {
    if (trigger.type !== "schedule" || trigger.cron === undefined) return []
    try { parseCron(trigger.cron) } catch (e) {
      const path = `triggers.${i}.cron`
      return [{ path, message: (e as Error).message, severity: "error", ...locate(readFileSync(join(root, flow.file), "utf8"))(path) }]
    }
    return []
  })
  return [...flow.problems, ...cron]
}

const COMMITS = /\bgit\b[^\n]*?\s(commit|merge|push|rebase|cherry-pick)(\s|$)/

/** Whether a script of the flow, or of a subflow, runs a git command that can move a branch. A guess from the text. */
function commits(root: string, flows: LoadedFlow[], name: string, seen = new Set<string>()): boolean {
  if (seen.has(name)) return false
  seen.add(name)
  return (flows.find((f) => f.name === name)?.def?.nodes ?? []).some((node) => {
    if (node.type === "flow") return commits(root, flows, node.flow, seen)
    if (node.type !== "script") return false
    let text = node.run ?? ""
    // `run` may call a script of the project by path.
    const files = [...(node.file ? [node.file] : []), ...[...text.matchAll(/\.flows\/scripts\/([\w./-]+)/g)].map((m) => m[1]!)]
    for (const file of files) {
      try { text += `\n${readFileSync(join(root, ".flows", "scripts", file), "utf8")}` } catch { /* the loader reports it */ }
    }
    return text.split("\n").some((line) => !/^\s*(#|\/\/|echo )/.test(line) && COMMITS.test(line))
  })
}

/** A git trigger without `paths` on a flow that commits sets itself off again. */
export function commitWarnings(root: string, flows: LoadedFlow[], flow: LoadedFlow): Problem[] {
  return (flow.def?.triggers ?? []).flatMap((trigger, i): Problem[] =>
    trigger.type === "git" && !trigger.paths && commits(root, flows, flow.name)
      ? [{ path: `triggers.${i}`, message: "this flow commits, so its own commits set off this trigger again: add `paths`", severity: "warning" }]
      : [])
}

export const validate: Command = (context, argv) => {
  const args = parse(argv, {}, 0, 1, USAGE.validate)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const [name] = args.args
  const all = loadFlows(root, config)
  const domains = loadDomains(root, all).filter((domain) => name === undefined || domain.name === name)
  const flows = name === undefined ? all : domains.length ? all.filter((flow) => flow.name === name) : [pickFlow(all, name)]
  for (const p of loadConfig(root).problems) context.out(formatProblem(".flows/config.yaml", p))
  let failed = false
  for (const flow of flows) {
    const problems = [...problemsOf(root, flow), ...commitWarnings(root, all, flow)]
    for (const p of problems) context.out(formatProblem(flow.file, p))
    const bad = problems.some((p) => p.severity === "error")
    failed ||= bad
    if (!bad) context.out(`${flow.name}: ok`)
  }
  for (const domain of domains) {
    for (const p of domain.problems) context.out(formatProblem(domain.file, p))
    const bad = domain.problems.some((p) => p.severity === "error")
    failed ||= bad
    if (!bad) context.out(`domain ${domain.name}: ok`)
  }
  if (!flows.length && name === undefined) context.out("no flows in .flows/flows/")
  return failed ? 1 : 0
}

function triggerText(trigger: Trigger): string {
  if (trigger.type === "schedule") return trigger.cron === undefined ? `every ${span(trigger.every_ms!)}` : `cron "${trigger.cron}"`
  if (trigger.type === "flow") return `after ${trigger.flows.join("|")} ${trigger.on}`
  return `git ${trigger.branch ?? "HEAD"}`
}

export const list: Command = (context, argv) => {
  parse(argv, {}, 0, 0, USAGE.list)
  const root = projectRoot(context.cwd)
  const flows = loadFlows(root, projectConfig(root))
  if (!flows.length) context.out("no flows in .flows/flows/")
  const runs = listRuns(root)
  for (const flow of flows) {
    const bad = problemsOf(root, flow).some((p) => p.severity === "error")
    const about = bad ? "invalid: see openflow validate" : `${flow.def!.nodes.length} node${flow.def!.nodes.length === 1 ? "" : "s"}  ${oneLine(flow.def!.title ?? "")}`
    context.out(`${flow.name.padEnd(20)} ${about}`.trimEnd())
    const needed = Object.entries(flow.def?.inputs ?? {}).filter(([, spec]) => spec.required && spec.default === undefined).map(([name]) => name)
    const triggers = (flow.def?.triggers ?? []).map(triggerText)
    const last = runs.find((run) => run.flow === flow.name)
    const more = [
      needed.length ? `requires: ${needed.join(", ")}` : "",
      triggers.length ? `triggers: ${triggers.join(", ")}` : "",
      last ? `last: ${last.id} ${last.status}, ${span(Date.now() - Date.parse(last.created_at))} ago` : "",
    ].filter(Boolean)
    if (more.length) context.out(`${" ".repeat(21)}${more.join("  ")}`)
  }
  return 0
}

/** Text inside a quoted Mermaid label. */
const label = (text: string) => oneLine(text, 80).replace(/[#&<>"]/g, (c) => `#${c === "#" ? "35" : c === "&" ? "amp" : c === "<" ? "lt" : c === ">" ? "gt" : "quot"};`)

/** Ids carry a prefix: a node named `end` would otherwise break the diagram. */
function mermaid(def: FlowDef): string {
  const nodes = def.nodes.map((node) => `  n_${node.id}["${label(node.id)}<br/>${node.type}${node.for_each ? ", for each" : ""}"]`)
  const edges = def.edges.map((edge) => {
    const text = [edge.on === "success" ? "" : edge.on, edge.when ? `when ${edge.when}` : "", edge.loop ? `max ${edge.loop.max}` : ""].filter(Boolean).join(", ")
    return `  n_${edge.from} ${edge.loop ? "-.->" : "-->"}${text ? `|"${label(text)}"|` : ""} n_${edge.to}`
  })
  return ["flowchart TD", ...nodes, ...edges].join("\n")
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
  const args = parse(argv, { mermaid: "boolean" }, 1, 1, USAGE.show)
  const root = projectRoot(context.cwd)
  const flow = pickFlow(loadFlows(root, projectConfig(root)), args.args[0]!)
  if (!flow.def) throw new CliError(`${flow.name} is invalid: openflow validate ${flow.name}`)
  const def = flow.def
  if (args.flag("mermaid")) {
    context.out(mermaid(def))
    return 0
  }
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

const scaffold = (name: string) => `# ${name}: say here what this flow is for.
# Check it with "openflow validate ${name}", run it with "openflow run ${name} task='...'".
version: 1
title: "${name}"
inputs:
  task: { type: string, default: Say hello, description: What to do }
nodes:
  # A set node computes values: no model and no shell.
  plan:
    type: set
    values: { text: "{{ inputs.task }}" }
  # An agent node uses default_provider from .flows/config.yaml.
  work:
    type: agent
    prompt: |
      {{ nodes.plan.output.text }}
    # skills: [build]        # folders under .flows/skills/
    # isolation: worktree    # its own git worktree and branch
  # A person decides:
  # approve: { type: human, prompt: "Keep {{ nodes.work.output.text }}?" }
  # A command, sandboxed by default:
  # test: { type: script, run: npm test }
edges:
  - plan -> work
  # - work -> test
  # - { from: test, to: work, on: failure, loop: { max: 3 } }
outputs:
  result: nodes.work.output.text
`

export const create: Command = (context, argv) => {
  const args = parse(argv, { from: "string" }, 1, 1, USAGE.new)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const name = args.args[0]!
  if (!/^[a-z][a-z0-9_-]*$/.test(name)) throw new CliError(`invalid flow name "${name}": use [a-z][a-z0-9_-]*`)
  const dir = join(root, ".flows", "flows")
  const file = join(dir, `${name}.yaml`)
  if (existsSync(file)) throw new CliError(`.flows/flows/${name}.yaml already exists`)
  const from = args.text("from")
  const source = from === undefined ? scaffold(name) : readFileSync(join(root, pickFlow(loadFlows(root, config), from).file), "utf8").replace(/^name:.*\r?\n/m, "")
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, source, { flag: "wx" })
  context.out(`created .flows/flows/${name}.yaml`)
  const problems = problemsOf(root, pickFlow(loadFlows(root, config), name))
  for (const p of problems) context.out(formatProblem(`.flows/flows/${name}.yaml`, p))
  if (problems.some((p) => p.severity === "error")) return 1
  context.out(`run it with: openflow run ${name}`)
  return 0
}
