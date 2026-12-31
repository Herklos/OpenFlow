// `validate`, `list`, `show` and `new`.
import { recordWords } from "../def/auto/words.ts"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { independenceNotes, unusableModels } from "../catalog/check.ts"
import { commitWarnings, problemsOf } from "../def/auto/warnings.ts"
import { converterWarnings } from "../files/convert/node.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import { refreshCatalog } from "../limits/refresh.ts"
import { KIND_NAME, loadKinds } from "../records/kinds.ts"
import { ruleProblems } from "../rules/check.ts"
import { loadRules, RULES_FILE } from "../rules/load.ts"
import { roleRows } from "../roles/list.ts"
import { roleFile } from "../roles/load.ts"
import { listRuns } from "../run/index.ts"
import { runIds } from "../run/read.ts"
import { costText, flowCosts } from "../stats/cost.ts"
import { durationText, flowDurations } from "../stats/duration.ts"
import { cronWords } from "../host/cron-words.ts"
import { summaries } from "../web/reads.ts"
import { createRunIndex } from "../web/runs.ts"
import type { FlowDef, FlowNode, Trigger } from "../types.ts"
import { checkedRoot, CliError, formatNote, formatProblem, oneLine, parse, pickFlow, projectConfig, projectRoot, interval, span, USAGE, whole, type Command, type Context } from "./common.ts"
import { showFiles } from "./artifacts/shown.ts"

export const validate: Command = async (context, argv) => {
  const args = parse(argv, {}, 0, 1, USAGE.validate)
  const root = checkedRoot(context)
  const config = projectConfig(root)
  const [name] = args.args
  const all = loadFlows(root, config)
  await refreshCatalog(root, config, all, 60 * 60_000)
  const domains = loadDomains(root, all).filter((domain) => name === undefined || domain.name === name)
  const kinds = loadKinds(root).filter((kind) => name === undefined || kind.name === name)
  const flows = name === undefined ? all : domains.length || kinds.length ? all.filter((flow) => flow.name === name) : [pickFlow(all, name)]
  for (const p of [...loadConfig(root).problems, ...unusableModels(config)]) context.out(formatProblem(".flows/config.yaml", p))
  let failed = false
  for (const kind of kinds) {
    for (const p of kind.problems) context.out(formatProblem(kind.file, p))
    const bad = !kind.def
    failed ||= bad
    if (!bad) context.out(`kind ${kind.name}: ok`)
  }
  for (const flow of flows) {
    const problems = [...problemsOf(root, flow), ...commitWarnings(root, all, flow), ...(flow.def ? converterWarnings(config, flow.def) : [])]
    for (const p of problems) context.out(formatProblem(flow.file, p))
    for (const note of independenceNotes(root, config, flow)) context.out(formatNote(flow.file, note))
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
  // A role no flow uses is checked here too; one in use also shows at its nodes.
  for (const { row } of name === undefined ? roleRows(root, config, all) : []) {
    for (const p of row.used_by.length ? [] : row.problems) context.out(formatProblem(roleFile(row.name), p))
    failed ||= !row.used_by.length && row.problems.some((p) => p.severity === "error")
  }
  const rules = loadRules(root)
  if (rules.source && (name === undefined || rules.rules.some((r) => r.flow === name))) {
    const problems = ruleProblems(root, all)
    for (const p of problems) context.out(formatProblem(RULES_FILE, p))
    const bad = problems.some((p) => p.severity === "error")
    failed ||= bad
    if (!bad) context.out(`rules: ${rules.rules.length} ok`)
  }
  if (!flows.length && name === undefined) context.out("no flows in .flows/flows/")
  return failed ? 1 : 0
}

function triggerText(trigger: Trigger): string {
  if (trigger.type === "schedule") return trigger.cron === undefined ? `every ${interval(trigger.every_ms!)}` : cronWords(trigger.cron)
  if (trigger.type === "flow") return `after ${trigger.flows.join("|")} ${trigger.on}`
  if (trigger.type === "occurrence") return `${trigger.before ? `${trigger.before} before ` : ""}each date of ${trigger.kind}`
  if (trigger.type === "record") return recordWords(trigger)
  if (trigger.type === "git") return `git ${trigger.branch ?? "HEAD"}`
  if (trigger.type === "poll") return `poll ${trigger.connection} every ${interval(trigger.every_ms)}`
  return trigger.type === "files" ? `files ${trigger.paths.join(" ")}` : "webhook"
}

export const list: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 0, USAGE.list)
  const root = projectRoot(context.cwd)
  const flows = loadFlows(root, projectConfig(root))
  if (args.flag("json")) {
    context.out(JSON.stringify({ flows: summaries({ root, runs: createRunIndex(root) }) }, null, 2))
    return 0
  }
  if (!flows.length) context.out("no flows in .flows/flows/")
  const runs = listRuns(root)
  const costs = flowCosts(runs)
  const durations = flowDurations(root, runs)
  for (const flow of flows) {
    const bad = problemsOf(root, flow).some((p) => p.severity === "error")
    const about = bad ? "invalid: see openflow validate" : `${flow.def!.nodes.length} node${flow.def!.nodes.length === 1 ? "" : "s"}  ${oneLine(flow.def!.title ?? "")}`
    context.out(`${flow.name.padEnd(20)} ${about}`.trimEnd())
    const needed = Object.entries(flow.def?.inputs ?? {}).filter(([, spec]) => spec.required && spec.default === undefined).map(([name]) => name)
    const triggers = (flow.def?.triggers ?? []).map(triggerText)
    const last = runs.find((run) => run.flow === flow.name)
    const cost = costs.get(flow.name)
    const duration = durations.get(flow.name)
    const more = [
      needed.length ? `requires: ${needed.join(", ")}` : "",
      triggers.length ? `triggers: ${triggers.join(", ")}` : "",
      last ? `last: ${last.id} ${last.status}, ${span(Date.now() - Date.parse(last.created_at))} ago` : "",
      cost ? costText(cost) : "",
      duration ? durationText(duration) : "",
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
  if (node.type === "chat") return `${node.provider}${node.model ? ` ${node.model}` : ""}${node.role ? ` role ${node.role}` : ""} ${node.options.map((o) => o.id).join("|")}`
  if (node.type === "agent") return [node.provider, node.model, node.role && `role ${node.role}`, node.proposals && `${node.proposals.count} proposals, ${node.proposals.pick} picks`, node.isolation === "worktree" ? "worktree" : ""].filter(Boolean).join(" ")
  if (node.type === "script") return oneLine(node.run ?? node.file ?? "", 60)
  if (node.type === "human") return node.options.map((o) => o.id).join("|")
  if (node.type === "flow") return node.flow
  if (node.type === "wait" && node.for) return `for ${"record" in node.for ? `${node.for.record.kind} ${node.for.record.id ?? node.for.record.when}` : "check" in node.for ? `${node.for.check.connection} ${node.for.check.get ?? node.for.check.tool}, every ${interval(node.for.check.every_ms)}` : node.for.files.paths.join(" ")}${node.up_to ? `, up to ${node.up_to}` : ""}`
  if (node.type === "wait") return node.until ?? `${node.duration_ms}ms`
  if (node.type === "http") return oneLine(`${node.method} ${node.url}`, 60)
  if (node.type === "tool") return `${node.connection}: ${node.tool}`
  if (node.type === "record") return `${node.action} ${node.kind}`
  if (node.type === "search") return oneLine(`${node.in.join(", ")}: ${node.query}`, 60)
  if (node.type === "file") return oneLine(`${node.action} ${node.path ?? node.glob}${node.to ? ` -> ${node.to}` : ""}`, 60)
  return Object.keys(node.values).join(" ")
}

export const show: Command = (context, argv) => {
  const args = parse(argv, { mermaid: "boolean", json: "boolean", index: "string" }, 1, 2, USAGE.show)
  const root = projectRoot(context.cwd)
  const [ref, node] = args.args as [string, string | undefined]
  if (node !== undefined) return showFiles(context, root, ref, node, whole(args.text("index"), "--index"), args.flag("json"))
  if (args.text("index") !== undefined) throw new CliError("--index goes with a run and a node: openflow show <run> <node> --index n")
  const flows = loadFlows(root, projectConfig(root))
  // `status` is what shows a run; an id alone is an easy slip.
  if (!flows.some((f) => f.name === ref) && (ref === "last" || runIds(root).includes(ref))) throw new CliError(`${ref} is a run, not a flow: openflow status ${ref}`)
  const flow = pickFlow(flows, ref)
  if (!flow.def) throw new CliError(`${flow.name} is invalid: openflow validate ${flow.name}`)
  const def = flow.def
  const runs = listRuns(root)
  const cost = flowCosts(runs).get(flow.name)
  const duration = flowDurations(root, runs).get(flow.name)
  if (args.flag("json")) {
    context.out(JSON.stringify({ flow, ...(cost ? { cost } : {}), ...(duration ? { duration } : {}) }, null, 2))
    return 0
  }
  if (args.flag("mermaid")) {
    context.out(mermaid(def))
    return 0
  }
  context.out(`${def.name}${def.title ? `: ${oneLine(def.title)}` : ""}`)
  if (cost) context.out(`cost: ${costText(cost)}`)
  if (duration) context.out(`time: ${durationText(duration)}, without waiting for people`)
  const inputs = Object.entries(def.inputs)
  if (inputs.length) context.out(`inputs: ${inputs.map(([k, v]) => `${k} (${v.type}${v.required ? ", required" : ""})`).join(", ")}`)
  if (def.triggers.length) context.out(`triggers: ${def.triggers.map(triggerText).join(", ")}`)
  if (def.one_at_a_time) context.out(`one at a time: ${def.one_at_a_time.key}${def.one_at_a_time.else === "skip" ? ", a second is not started" : ", a second waits"}`)
  context.out("nodes:")
  for (const node of def.nodes) context.out(`  ${node.id.padEnd(16)} ${node.type.padEnd(7)} ${detail(node)}${node.for_each ? `  for each ${oneLine(node.for_each.items, 60)}` : ""}`.trimEnd())
  context.out("edges:")
  for (const edge of def.edges) {
    const extra = [edge.on === "success" ? "" : `on ${edge.on}`, edge.when ? `when ${oneLine(edge.when, 80)}` : "", edge.loop ? `loop max ${edge.loop.max}` : ""].filter(Boolean)
    context.out(`  ${edge.from} -> ${edge.to}${extra.length ? `  [${extra.join(", ")}]` : ""}`)
  }
  return 0
}

const kindFile = (name: string, prefix: string) => `# What one ${name} holds. Check it with "openflow validate", add one with "openflow record new ${name} title=...".
# A record is .flows/records/${name}/${prefix}-1.md, and is in git.
version: 1
title: "${name}"
prefix: ${prefix}
# A new record gets the first status. done: true marks the ones that need no more work.
statuses:
  - { id: open }
  - { id: done, done: true }
# Every record has a title, a status and a text body. These are what else it holds.
fields:
  owner: { type: string, title: Who looks after it }
  due: { type: string, format: date }
  # amount: { type: number, format: money, unit: EUR }
  # priority: { type: string, enum: [low, normal, high], default: normal }
  # parent: { type: link, kind: ${name} }      # the id of another record; many: true for a list
`

/** Three letters of the name, lengthened until no other kind has them. */
function freePrefix(name: string, taken: Set<string | undefined>): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "")
  for (let length = 3; length <= Math.min(letters.length, 10); length++) if (!taken.has(letters.slice(0, length))) return letters.slice(0, length)
  for (let n = 2; ; n++) if (!taken.has(`${letters.slice(0, 3)}${n}`)) return `${letters.slice(0, 3)}${n}`
}

function createKind(context: Context, root: string, name: string): number {
  if (!KIND_NAME.test(name) || name === "check") throw new CliError(`invalid kind name "${name}": use [a-z][a-z0-9_-]*, and not "check"`)
  const path = `.flows/kinds/${name}.yaml`
  if (existsSync(join(root, path))) throw new CliError(`${path} already exists`)
  const prefix = freePrefix(name, new Set(loadKinds(root).map((k) => k.def?.prefix)))
  mkdirSync(join(root, ".flows", "kinds"), { recursive: true })
  writeFileSync(join(root, path), kindFile(name, prefix), { flag: "wx" })
  context.out(`created ${path}`)
  context.out(`add one with: openflow record new ${name} title='...'`)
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
  const args = parse(argv, { from: "string", kind: "string" }, 0, 1, USAGE.new)
  const root = projectRoot(context.cwd)
  const kind = args.text("kind")
  if (kind !== undefined) {
    if (args.args.length || args.text("from") !== undefined) throw new CliError(`give either a flow name or --kind: ${USAGE.new}`)
    return createKind(context, root, kind)
  }
  if (!args.args.length) throw new CliError(`usage: openflow ${USAGE.new}`)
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
