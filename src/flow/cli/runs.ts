// Read-only views: `runs`, `status`, `log`, `needs`, `verify`.
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync } from "node:fs"
import { join } from "node:path"
import { hostStatus } from "../host/index.ts"
import { pollProblems } from "../host/poll/problems.ts"
import { leaveRefused, refusedStarts } from "../host/triggers/refused.ts"
import { listRuns, nodeDir, readNeeds, readRun, verifyRun } from "../run/index.ts"
import { modelUnknown, proposalLines, unitName } from "../run/proposals/words.ts"
import { runDir } from "../run/journal.ts"
import { readUsed } from "../run/state/usage.ts"
import { runIds } from "../run/read.ts"
import type { NodeState, RunState, Usage } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { approvedLine, forMe } from "../people/may.ts"
import { whoTypes } from "../people/me.ts"
import { askedLine } from "../run/state/due.ts"
import { createRunIndex } from "../web/runs.ts"
import { list as suspendedProviders } from "../run/suspend/index.ts"
import { usd } from "../limits/price.ts"
import { tableLines } from "../files/table/field.ts"
import { shownLines } from "./artifacts/shown.ts"
import { suspendedNeeds } from "./providers/suspended.ts"
import { clean, CliError, filled, findRun, headline, oneLine, questionLines, parse, projectConfig, projectRoot, runId, span, USAGE, whole, type Command, type Context } from "./common.ts"
import { treeOf } from "./follow.ts"
import { decideCommand, ending } from "./hosting.ts"
import { failedItems, itemCount, logOf } from "./items/words.ts"
import { projectStatus } from "./ops/project.ts"
import { refusedNeeds } from "./ops/refused.ts"
import { stopNeeds } from "./ops/stopped.ts"
import { leaveLost } from "../down/broken.ts"
import { afterStop } from "../down/listed.ts"
import { awaitsWords, heldWords } from "../run/state/held.ts"
import { acceptable } from "../run/items/onward.ts"

export const runs: Command = (context, argv) => {
  const args = parse(argv, { flow: "string", status: "string", limit: "string", json: "boolean" }, 0, 0, USAGE.runs)
  const limit = whole(args.text("limit"), "--limit")
  const root = projectRoot(context.cwd)
  const wanted = (r: { flow: string; status: string }) => (!args.text("flow") || r.flow === args.text("flow")) && (!args.text("status") || r.status === args.text("status"))
  if (args.flag("json")) {
    context.out(JSON.stringify({ runs: createRunIndex(root).list().filter(wanted).slice(0, limit) }, null, 2))
    return 0
  }
  const found = listRuns(root).filter(wanted)
  if (!found.length) context.out("no runs")
  for (const r of found.slice(0, limit)) context.out(`${r.id}  ${r.status.padEnd(9)}  ${r.flow}  ${oneLine(r.title ?? "", 80)}`.trimEnd() + (r.waits_for ? `  (waits for ${r.waits_for}: one at a time)` : ""))
  return 0
}

const took = (from?: string, to?: string) => (from ? span((to ? Date.parse(to) : Date.now()) - Date.parse(from)) : "")

function spent(usage: Usage[]): string {
  const sum = (key: keyof Usage) => usage.reduce((total, u) => total + (u?.[key] ?? 0), 0)
  const tokens = sum("input_tokens") + sum("output_tokens")
  const cost = sum("cost_usd")
  return [tokens ? `${tokens} tokens` : "", cost ? usd(cost, 4) : "", sum("estimated_usd") ? `(${usd(sum("estimated_usd"), 4)} of it estimated)` : ""].filter(Boolean).join("  ")
}

/** What the attempt at work has used so far: the journal knows it only once the attempt ends. */
function soFar(root: string, run: string, node: NodeState): Usage[] {
  const last = node.attempts.at(-1)
  const used = last?.status === "running" && !last.usage ? readUsed(root, run, { node: node.id, visit: node.visit, attempt: last.n }) : undefined
  return used ? [used.usage] : []
}

/** `  (2 attempts, last 3m55s  183854 tokens  $0.2397)` when this visit was tried again. A list that ran once per item is not that: every attempt has an `index`. `live` is `soFar` of an attempt still running. */
function tried(node: NodeState, live: Usage[]): string {
  const start = node.started_at
  if (!start) return ""
  const attempts = node.attempts.filter((a) => a.started_at >= start)
  if (attempts.length < 2 || attempts.some((a) => a.index !== undefined)) return ""
  const last = attempts.at(-1)!
  const usage = last.status === "running" && !last.usage ? live : last.usage ? [last.usage] : []
  return `  (${attempts.length} attempts, last ${[took(last.started_at, last.ended_at), spent(usage)].filter(Boolean).join("  ")})`
}

/** Duration, model, tokens and cost, over all attempts of the node, then `tried` when this visit was tried again. `below`: what the subflows of a flow node used, and a running attempt. `live`: that attempt alone. */
function figures(node: NodeState, below: Usage[], live: Usage[], mock: boolean): string {
  if (!node.started_at) return ""
  return [took(node.started_at, node.ended_at), node.model && modelUnknown(node) ? "model not known (its command has no {model})" : node.model ? `${mock ? "mock, asked as " : ""}${node.model}` : "", node.independence ? "(another model of the same maker)" : "", spent([...node.attempts.map((a) => a.usage!), ...below])].filter(Boolean).join("  ") + tried(node, live)
}

/** What the owner can do now, as commands. */
function ways(root: string, run: RunState, needs: NeedItem[]): string[] {
  const out = needs.map(decideCommand)
  const failed = run.error?.node
  const retry = `openflow retry ${run.parent?.run ?? run.id}`
  if (run.status === "failed" || run.status === "cancelled") {
    if (failed) out.push(logOf(run.id, failed, run.nodes[failed]?.failed?.[0]?.index))
    if (failed && !run.parent && "accept" in acceptable({ root, config: projectConfig(root), read: (id) => readRun(root, id) }, run)) out.push(`${retry} --accept   # takes the answer it gave`)
    out.push(retry)
  } else if (run.waits_for) out.push(`openflow status ${run.waits_for}`)
  else if (run.status === "succeeded" && Object.values(run.nodes).some((n) => n.failed?.length)) {
    out.push(`${retry}   # runs the failed items again`)
  } else if (run.pause?.reason === "provider") out.push(`openflow providers resume ${run.pause.providers?.[0]}`)
  else if (run.status === "paused") out.push(`openflow resume ${run.id}`)
  else if (run.status !== "succeeded" && !needs.length && !hostStatus(root).running) out.push("openflow up   # no host is running")
  return out
}

/** Called runs named on the line of a step. */
const CHILDREN = 3

export const status: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 1, USAGE.status)
  const root = projectRoot(context.cwd)
  if (!args.args.length) return projectStatus(context, root, args.flag("json"))
  const run = findRun(root, args.args[0]!)
  if (args.flag("json")) {
    const tree = new Set(treeOf(root, run.id).map((r) => r.id))
    const own = createRunIndex(root).list().find((s) => s.id === run.id)
    context.out(JSON.stringify({ run, usage_total: own?.usage_total ?? run.usage, ...(own?.chain ? { chain: own.chain } : {}), needs: readNeeds(root).filter((n) => tree.has(n.run)) }, null, 2))
    return 0
  }
  context.out(`${run.id}  ${run.flow}  ${run.status}${run.title ? `  ${oneLine(run.title)}` : ""}`)
  if (run.held) context.out(`  queued: ${heldWords(run.held)}`)
  if (run.waits_for) context.out(`  queued: waits for ${run.waits_for}, which has the same value "${oneLine(run.queue?.key ?? "", 100)}" (one_at_a_time)`)
  const { providers } = projectConfig(root)
  /** The mock provider answers whatever model is asked for: its name alone would say that it was used. */
  const mocked = (id: string) => { const at = run.def.nodes.find((n) => n.id === id); return !!at && "provider" in at && providers[at.provider]?.type === "mock" }
  const summaries = createRunIndex(root).list()
  const own = summaries.find((s) => s.id === run.id)
  const total = [took(run.first_started_at ?? run.started_at, run.ended_at), spent([own?.usage_total ?? run.usage, ...Object.values(run.nodes).flatMap((n) => soFar(root, run.id, n))])].filter(Boolean).join("  ")
  if (total) context.out(`  took ${total}`)
  if (run.cause) context.out(`  set off by ${run.cause.run}`)
  if (own?.chain) context.out(`  set off ${own.chain.runs} more ${own.chain.runs === 1 ? "run" : "runs"}${spent([own.chain.usage]) ? `, with this one  ${spent([own.chain.usage])}` : ""}`)
  for (const node of Object.values(run.nodes)) {
    const items = node.items ? `  ${itemCount(node.items)}` : ""
    const error = node.error ? `  ${oneLine(node.error.message, 500)}` : ""
    const children = node.children.length ? `  runs ${node.children.slice(0, CHILDREN).join(" ")}${node.children.length > CHILDREN ? ` and ${node.children.length - CHILDREN} more (--json has them all)` : ""}` : ""
    const live = soFar(root, run.id, node)
    const detail = figures(node, [...summaries.filter((s) => s.parent?.run === run.id && s.parent.node === node.id).map((s) => s.usage_total), ...live], live, mocked(node.id))
    context.out(`  ${node.id.padEnd(16)} ${node.held?.why === "paused" ? "held" : node.status}${node.visit > 1 ? ` (visit ${node.visit})` : ""}${detail ? `  ${detail}` : ""}${items}${children}${error}${node.held && node.held.why !== "paused" ? `  (${heldWords(node.held)})` : ""}${node.awaits ? `  (${oneLine(awaitsWords(node.awaits), 600)})` : ""}`)
    for (const line of [...failedItems(run.id, node), ...proposalLines(node)]) context.out(`      ${line}`)
  }
  // A question asked inside a subflow is answered there.
  const tree = new Set(treeOf(root, run.id).map((r) => r.id))
  const needs = readNeeds(root).filter((n) => tree.has(n.run))
  for (const need of needs) context.out(`needs: ${need.run === run.id ? "" : `${need.run} `}${need.node}${need.index === undefined ? "" : `[${need.index}]`}: ${headline(need.request.prompt)}${askedLine(need.request) ? `  (${askedLine(need.request)})` : ""}`)
  if (run.pause?.message) context.out(`paused: ${oneLine(run.pause.message, 500)}`)
  if (run.error) context.out(`error: ${oneLine(run.error.message, 500)}`)
  if (run.note) context.out(`note: ${oneLine(run.note, 500)}`)
  // What the steps printed can be a whole log: a few lines of it here, all of it with `log` and `--json`.
  const made = run.outputs === undefined ? [] : ending(root, run)
  if (made.length) context.out(run.def.outputs ? `outputs: ${made[0]}` : ["outputs:", ...made.map((line) => `  ${line}`)].join("\n"))
  const next = ways(root, run, needs)
  if (next.length) context.out(["next:", ...next.map((line) => `  ${line}`)].join("\n"))
  return 0
}

const neededFor = (need: NeedItem, field: string) => {
  const options = need.request.options.filter((o) => o.requires?.includes(field)).map((o) => o.id)
  return options.length ? `needed for ${options.join(", ")}` : ""
}

export const needs: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean", mine: "boolean", leave: "string" }, 0, 0, USAGE.needs)
  const root = projectRoot(context.cwd)
  const left = args.text("leave")
  if (left !== undefined) {
    const lost = left.endsWith(".json") ? leaveLost(root, left) : 0
    if (lost) {
      context.out(`${left} no longer listed`)
      return 0
    }
    const count = leaveRefused(root, left)
    if (!count) throw new CliError(`no start of "${left}" was refused`)
    context.out(`${count === 1 ? "one refused start" : `${count} refused starts`} of ${left} no longer listed`)
    return 0
  }
  const { people } = projectConfig(root)
  const me = whoTypes(root, people)
  if (args.flag("mine") && !me) throw new CliError(people ? "OpenFlow does not know who you are: openflow people says how" : "--mine needs `people` in .flows/config.yaml")
  const found = readNeeds(root).filter((n) => !args.flag("mine") || forMe(people!, n.request, me!))
  if (args.flag("json")) {
    context.out(JSON.stringify({ needs: found, suspended: suspendedProviders(root), polls: pollProblems(root), refused: refusedStarts(root), ...afterStop(root) }, null, 2))
    return 0
  }
  const waiting = suspendedNeeds(root)
  for (const one of pollProblems(root)) waiting.push(`the poll of ${one.flow} through "${one.connection}" failed ${one.failures} times: ${oneLine(one.message, 300)}\n  > openflow connections tools ${one.connection}`)
  waiting.push(...refusedNeeds(root), ...stopNeeds(root))
  if (!found.length && !waiting.length) context.out("nothing waits for you")
  for (const line of waiting) context.out(line)
  for (const need of found) {
    context.out(`${need.run}  ${need.flow}  ${need.node}${need.index === undefined ? "" : ` --index ${need.index}`}  (${need.request.options.map((o) => o.id).join("|")})`)
    if (askedLine(need.request)) context.out(`  ${oneLine(askedLine(need.request))}`)
    if (approvedLine(people, need.request)) context.out(`  ${oneLine(approvedLine(people, need.request))}`)
    // Proposals are long: their question by its first line, and where to read them.
    const lines = need.request.picking
      ? [`  ${headline(need.request.prompt)}`, `  openflow status ${need.run} gives each one's --index; openflow log ${need.run} ${need.node} --output --index <n> shows it`]
      : questionLines(need.request.prompt)
    for (const line of lines) context.out(line)
    for (const line of shownLines(root, need.run, need.request)) context.out(`  ${line}`)
    for (const [name, spec] of Object.entries(need.request.fields)) {
      context.out(`  ${name}: ${[spec.title && oneLine(spec.title), spec.format ?? spec.type, spec.unit, spec.required ? "required" : neededFor(need, name), ...filled(need, name)].filter(Boolean).join(", ")}`)
      if (spec.type === "table") for (const line of tableLines(spec.columns!, spec.default)) context.out(`    ${clean(line)}`)
    }
    const run = readRun(root, need.run)
    for (const node of Object.values(run?.nodes ?? {})) for (const line of failedItems(need.run, node)) context.out(`  ${node.id} ${line}`)
    context.out(`  > ${decideCommand(need)}`)
  }
  return 0
}

/** One file of one visit (the latest by default), per item. */
function files(root: string, run: string, node: string, kind: string, index?: number, wanted?: number, state?: NodeState): { name: string; file: string }[] {
  const base = join(runDir(root, run), "nodes", node)
  let names: string[]
  try { names = readdirSync(base) } catch { return [] }
  const all = names.flatMap((name) => {
    const match = /^(\d+)(?:\.(\d+))?$/.exec(name)
    return match ? [{ visit: Number(match[1]), index: match[2] === undefined ? undefined : Number(match[2]) }] : []
  })
  const visit = wanted ?? Math.max(...all.map((a) => a.visit))
  return all.filter((a) => a.visit === visit && (index === undefined || a.index === index))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((a) => ({ name: `${node} visit ${a.visit}${a.index === undefined || !state ? (a.index === undefined ? "" : ` item ${a.index}`) : unitName(state, a.index)}`, file: join(nodeDir(root, run, node, a.visit, a.index), kind) }))
}

function copy(context: Context, file: string, offset: number): number {
  let fd: number
  try { fd = openSync(file, "r") } catch { return offset }
  try {
    const size = fstatSync(fd).size
    if (size <= offset) return offset
    const chunk = Buffer.alloc(Math.min(size - offset, 1024 * 1024))
    const got = readSync(fd, chunk, 0, chunk.length, offset)
    // Whole lines only, so a character or an escape is never cut; a longer line goes as it is.
    const end = chunk.subarray(0, got).lastIndexOf(10) + 1 || (got === chunk.length ? got : 0)
    if (end) context.out(clean(chunk.subarray(0, end).toString("utf8").replace(/\n$/, "")))
    return offset + end
  } finally { closeSync(fd) }
}

/** `--prompt` and `--output`: whole files, under a header when there are several. */
function dump(context: Context, found: { name: string; file: string }[]): number {
  let shown = 0
  for (const { name, file } of found) {
    let text: string
    try { text = readFileSync(file, "utf8") } catch { continue }
    if (found.length > 1) context.out(`== ${name} ==`)
    context.out(clean(text).replace(/\n$/, ""))
    shown++
  }
  return shown
}

export const log: Command = async (context, argv) => {
  const args = parse(argv, { follow: "boolean", prompt: "boolean", output: "boolean", visit: "string", index: "string" }, 2, 2, USAGE.log)
  const root = projectRoot(context.cwd)
  const [ref, node] = args.args as [string, string]
  const run = findRun(root, ref)
  const id = run.id
  if (!Object.hasOwn(run.nodes, node)) throw new CliError(`no node ${node} in ${id}`)
  const index = whole(args.text("index"), "--index")
  const visit = whole(args.text("visit"), "--visit")
  const visits = run.nodes[node]!.visit
  if (visit !== undefined && (visit < 1 || visit > visits)) throw new CliError(`${node} in ${id} has ${visits} visit(s)`)
  if (args.flag("prompt") || args.flag("output")) {
    for (const [wanted, kind] of [["prompt", "prompt.md"], ["output", "output.json"]] as const) {
      if (!args.flag(wanted)) continue
      let found = files(root, id, node, kind, index, visit, run.nodes[node])
      // The output of a node with proposals is the picked one; each proposal's own is read with --index.
      if (kind === "output.json" && index === undefined && run.nodes[node]!.proposals?.some((p) => p.picked)) found = [{ name: node, file: join(nodeDir(root, id, node, visit ?? visits), kind) }]
      if (!dump(context, found)) context.err(`no ${wanted}`)
    }
    return 0
  }
  const offsets = new Map<string, number>()
  let shown = ""
  for (;;) {
    const state = readRun(root, id)!.nodes[node]!.status
    const live = state === "pending" || state === "running" || state === "retrying"
    const moving = args.flag("follow") && visit === undefined && live && hostStatus(root).running
    const found = files(root, id, node, "log.txt", index, visit, run.nodes[node])
    for (const { name, file } of found) {
      const offset = offsets.get(file) ?? 0
      if (found.length > 1 && shown !== name && copy({ ...context, out: () => {} }, file, offset) > offset) {
        context.out(`== ${name} ==`)
        shown = name
      }
      let next = copy(context, file, offset)
      while (next > (offsets.get(file) ?? 0)) {
        offsets.set(file, next)
        next = copy(context, file, next)
      }
    }
    if (!moving) break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!offsets.size) context.err("no log yet")
  if (run.nodes[node]!.chat) context.err(`what both sides said: openflow talk ${id} ${node}`)
  return 0
}

export const verify: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 1, USAGE.verify)
  const root = projectRoot(context.cwd)
  const ids = args.args.length ? [runId(root, args.args[0]!)] : runIds(root)
  let failed = false
  if (args.flag("json")) {
    const results = ids.map((id) => ({ id, ...verifyRun(root, id) }))
    context.out(JSON.stringify({ runs: results }, null, 2))
    return results.every((r) => r.ok) ? 0 : 1
  }
  for (const id of ids) {
    const result = verifyRun(root, id)
    failed ||= !result.ok
    context.out(result.ok ? `${id}  ok` : `${id}  broken at line ${result.line}: ${result.reason}. openflow repair ${id} cuts it at the last good event`)
  }
  if (!ids.length) context.out("no runs")
  return failed ? 1 : 0
}
