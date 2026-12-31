// Prints the node transitions of a run and its subflows until it ends or needs a person. Reads only the journals.
import { forMe } from "../people/may.ts"
import { whoTypes } from "../people/me.ts"
import { limitNote } from "../records/limits/limits.ts"
import { createInterface } from "node:readline/promises"
import { isObject } from "../def/expr-eval.ts"
import { loadConfig } from "../def/index.ts"
import { listRuns, readEvents, readNeeds, readRun } from "../run/index.ts"
import { tableToCsv } from "../files/table/field.ts"
import type { Gesture, InputSpec, Json, RunState } from "../types.ts"
import { editorOf, editTable, tableArgument } from "../files/table/terminal.ts"
import type { NeedItem } from "../web/contract.ts"
import { listProgress } from "./items/progress.ts"
import { shownLines } from "./artifacts/shown.ts"
import { clean, filled, oneLine, projectConfig, projectRoot, type Context } from "./common.ts"
import { chatAnswer } from "../talk/answer.ts"
import { askedLine } from "../run/state/due.ts"
import { awaitsWords, heldWords } from "../run/state/held.ts"

export type Follow = {
  root: string
  id: string
  /** Last event already seen per run; those are not printed. */
  since?: ReadonlyMap<string, number>
  print: (line: string) => void
  signal: AbortSignal
  /** False once nothing will move the run. */
  alive: () => boolean
  /** Set when a person can answer here. */
  decide?: (gesture: Gesture) => Promise<string | undefined>
  /** Takes the person's answer in place of the question-by-question prompt. */
  ask?: (needs: NeedItem[]) => Promise<Gesture | undefined>
  /** False: not how far a list is, for `--json`, which prints what it always did. */
  lists?: boolean
  /** Set when this process runs the attempts: how to answer from elsewhere. Leaving would end an attempt that asks about a write. */
  holds?: (need: NeedItem) => string
}

export type Outcome = { run?: RunState; needs: NeedItem[]; /** The host stopped. `seen`: what was printed of each run, to go on from. */ lost?: true; seen?: ReadonlyMap<string, number>; /** Only a date this far off moves the run. */ until?: string; /** What it waits for outside. */ awaits?: string }

/** A command does not sit and wait for longer than this: `openflow up` carries the run on. */
const FAR_MS = 5 * 60_000
const NEVER = "9999-12-31T00:00:00.000Z"

/** The next date the waiting nodes of a run and its subflows wait for. */
function nextDate(root: string, tree: RunState[], now: number): string | undefined {
  const awaited = tree.flatMap((run) => Object.values(run.nodes).flatMap((node) => node.awaits ?? []))
  // Nobody can say when something outside happens: only after a while does it count as far.
  if (awaited.some(({ since }) => now - Date.parse(since) <= FAR_MS)) return
  const dates = tree.flatMap((run) => readEvents(root, run.id).flatMap((event) => {
    const { node, until } = event.data as { node?: string; until?: string }
    return event.type === "node_waiting" && until && run.nodes[node!]?.status === "waiting" && Date.parse(until) > now ? [until] : []
  }))
  return [...dates, ...awaited.map(({ until }) => until ?? NEVER)].sort()[0]
}

const ENDED = new Set(["succeeded", "failed", "cancelled"])

export function treeOf(root: string, id: string): RunState[] {
  const run = readRun(root, id)
  if (!run) return []
  return [run, ...Object.values(run.nodes).flatMap((node) => node.children.filter(Boolean).flatMap((child) => treeOf(root, child)))]
}

function describe(type: string, data: any): string | undefined {
  const at = data.index === undefined || data.picking || data.request?.picking ? data.node : `${data.node}[${data.index}]`
  const why = data.error ? `: ${oneLine(data.error.message ?? data.error.code)}` : ""
  if (type === "chat_message") return data.by === "agent" ? `${at}: ${clean(data.text).replace(/\n/g, "\n    ")}` : undefined
  if (type === "node_waiting" && data.request?.chat) {
    const { error, draft, full } = data.request.chat
    const more = error || draft !== undefined || full ? `\n${clean(data.request.prompt).replace(/^/gm, "    ")}` : ""
    return `${[`${at} is your turn`, askedLine(data.request)].filter(Boolean).join(", ")}${more}`
  }
  if (type === "node_held") return `${at} ${heldWords(data)}`
  if (type === "node_started") return `${data.node} started${data.visit > 1 ? ` (visit ${data.visit})` : ""}${data.left_out ? `, ${data.left_out} done in earlier runs left out` : ""}`
  if (type === "node_finished") return `${data.node} ${data.status}${why}`
  if (type === "node_skipped") return `${data.node} skipped`
  if (type === "node_interrupted") return `${at} interrupted`
  if (type === "node_waiting" && data.request) return [`${at} waits for a person`, askedLine(data.request)].filter(Boolean).join(", ")
  if (type === "node_reminded") return `${at} reminder sent`
  if (type === "node_waiting" && data.awaits) return `${at} ${oneLine(awaitsWords({ what: data.awaits, until: data.until }))}`
  if (type === "node_waiting" && data.problem) return `${at} cannot look for what it waits for: ${oneLine(data.problem, 500)}`
  if (type === "node_waiting" && data.until) return `${at} waits until ${data.until}`
  if (type === "node_approved") return `${at}: ${oneLine(data.by)} chose ${oneLine(data.choice)}, and more people have to`
  if (type === "node_decided") return `${at} decided: ${oneLine(data.choice)}${data.by === "due" ? " (the due date passed)" : Array.isArray(data.approvals) ? ` (by ${oneLine(data.approvals.map((a: { by: string }) => a.by).join(", "))})` : data.rule ? ` (by rule ${oneLine(data.rule)})` : isObject(data.phone) ? ` (from ${oneLine(data.phone.name)})` : ""}`
  if (type === "attempt_finished" && data.status === "failed") return (data.error as { code?: string } | undefined)?.code === "over_budget" ? `${at} attempt ${data.attempt} stopped by a cap${why}` : `${at} attempt ${data.attempt} failed${why}`
  const by = data.by ? ` by ${oneLine(data.by)}` : ""
  if (type === "run_paused") return `run paused${by}${data.message ? `: ${oneLine(data.message, 500)}` : ""}`
  if (type === "run_resumed") return `run resumed${by}`
  if (type === "run_finished") return `run ${data.status}${why}${data.note ? `: ${oneLine(data.note, 500)}` : ""}`
}

export async function ask(context: Context, need: NeedItem, signal: AbortSignal): Promise<Gesture | undefined> {
  const reader = createInterface({ input: process.stdin, output: process.stdout })
  const stop = new AbortController()
  reader.on("SIGINT", () => process.kill(process.pid, "SIGINT"))
  reader.on("close", () => stop.abort())
  const question = (text: string) => reader.question(text, { signal: AbortSignal.any([signal, stop.signal]) })
  try {
    if (need.request.chat) return await chatAnswer(need, () => question("you> "), context.out)
    const { options, fields, prompt } = need.request
    context.out(`\n${need.node}: ${clean(prompt)}`)
    if (askedLine(need.request)) context.out(`  ${oneLine(askedLine(need.request))}`)
    for (const line of shownLines(projectRoot(context.cwd), need.run, need.request)) context.out(`  ${line}`)
    options.forEach((o, i) => context.out(`  ${i + 1}) ${o.id}  ${oneLine(o.label)}`))
    let choice: string | undefined
    while (!choice) {
      const answer = (await question("choice (empty to leave it waiting): ")).trim()
      if (!answer) return
      choice = options[Number(answer) - 1]?.id ?? options.find((o) => o.id === answer)?.id
    }
    const values: [string, Json][] = []
    for (const [name, spec] of Object.entries(fields)) {
      if (spec.type === "table") {
        const rows = await askTable(context, name, spec, question)
        if (rows !== undefined) values.push([name, rows])
        continue
      }
      const answer = await question(`${spec.title ? `${oneLine(spec.title)} [${name}]` : name} (${spec.format ?? spec.type}${limitNote(spec)}${spec.required ? ", required" : ""}${filled(need, name).map((s) => `, ${s}`).join("")}): `)
      if (answer !== "") values.push([name, fieldValue(spec.type, answer)])
    }
    const note = await question("note: ")
    const index = need.index === undefined ? {} : { index: need.index }
    return { type: "decide", run: need.run, node: need.node, ...index, choice, note, fields: Object.fromEntries(values), by: "owner" }
  } catch {
    return
  } finally { reader.close() }
}

/** The rows are shown; with an editor they are corrected there, else given as a file. Empty keeps them. */
async function askTable(context: Context, name: string, spec: InputSpec, question: (text: string) => Promise<string>): Promise<Json | undefined> {
  const title = spec.title ? `${oneLine(spec.title)} [${name}]` : name
  context.out(`  ${title} (table):\n${tableToCsv(spec.columns!, spec.default).trimEnd().split("\n").map((line) => `    ${clean(line)}`).join("\n")}`)
  const editor = editorOf(process.env)
  for (;;) {
    const answer = (await question(editor ? "  edit these rows? (y, or empty to keep them): " : "  @file.csv with other rows (empty to keep these): ")).trim()
    if (!answer) return
    try {
      if (editor && /^y(es)?$/i.test(answer)) return editTable(spec, editor, spec.default)
      return tableArgument(name, spec, answer, context.cwd)
    } catch (error) { context.out(`  ${(error as Error).message}`) }
  }
}

export function fieldValue(type: string, text: string): Json {
  if (type === "string") return text
  try { return JSON.parse(text) as Json } catch { return text }
}

export async function follow(context: Context, options: Follow): Promise<Outcome> {
  const { root, id, print, signal } = options
  const seen = new Map<string, number>(options.since)
  const names = new Map<string, string>([[id, ""]])
  const lists = new Map<string, ReturnType<typeof listProgress>>()
  let settled = ""
  let steady = 0
  let queued = false
  const told = new Set<string>()
  const { max_runs } = loadConfig(root).config
  const flush = () => {
    const tree = treeOf(root, id)
    const found: { ts: string; rank: number; line: string }[][] = []
    for (const run of tree) {
      const own: (typeof found)[number] = []
      found.push(own)
      if (!names.has(run.id)) names.set(run.id, `${names.get(run.parent?.run ?? "") ?? ""}${run.parent?.node}/`)
      if (options.lists !== false && !lists.has(run.id) && run.def.nodes.some((node) => node.for_each)) {
        lists.set(run.id, listProgress(root, run.id, seen.get(run.id) ?? 0, (event) => describe(event.type, event.data)))
      }
      for (const event of readEvents(root, run.id, seen.get(run.id) ?? 0)) {
        seen.set(run.id, event.seq)
        const depth = names.get(run.id)!.split("/").length
        for (const line of lists.get(run.id)?.(event) ?? [describe(event.type, event.data)]) {
          if (!line) continue
          // Within one millisecond a parent starts before its subflow and ends after it.
          own.push({ ts: event.ts, rank: event.type.endsWith("finished") ? -depth : depth, line: `  ${names.get(run.id)}${line}` })
        }
      }
    }
    // Merged, not sorted: the lines of one run stay in the order of its journal.
    const before = (a: (typeof found)[number][number], b: typeof a) => a.ts.localeCompare(b.ts) || a.rank - b.rank
    for (let left = found.filter((own) => own.length); left.length; left = left.filter((own) => own.length)) {
      print(left.reduce((first, own) => (before(own[0]!, first[0]!) < 0 ? own : first)).shift()!.line)
    }
    return tree
  }
  for (;;) {
    const alive = options.alive()
    const tree = flush()
    const run = tree[0]
    if (run && ENDED.has(run.status)) return { run, needs: [] }
    if (!queued && run?.status === "queued") {
      const active = listRuns(root).filter((r) => !r.parent && r.status === "running").length
      if ((queued = active >= max_runs)) print(`queued: ${active} of ${max_runs} runs are active`)
    }
    // Queued behind a run that waits for a person, or is paused: nothing here moves until that one does.
    const behind = tree.find((r) => r.waits_for && !tree.some((other) => other.id === r.waits_for))?.waits_for
    const ahead = behind ? readRun(root, behind) : undefined
    if (run && (ahead?.status === "waiting" || ahead?.status === "paused")) return { run, needs: [] }
    const ids = new Set(tree.map((r) => r.id))
    const needs = readNeeds(root).filter((need) => ids.has(need.run))
    // Twice in a row, so that a journal read in the middle of a step does not count.
    const stamp = tree.map((r) => r.seq).join(",")
    const date = run?.status === "waiting" && !needs.length ? nextDate(root, tree, Date.now()) : undefined
    const far = date !== undefined && Date.parse(date) - Date.now() > FAR_MS
    // A pause lets attempts at work end: leaving now would cut them off.
    const still = run?.status === "paused" && !tree.some((r) => Object.values(r.nodes).some((n) => n.status === "running"))
    steady = run && (still || (run.status === "waiting" && (needs.length || far))) && stamp === settled ? steady + 1 : 0
    settled = stamp
    if (steady >= 2) {
      const awaits = tree.flatMap((r) => Object.values(r.nodes).flatMap((n) => n.awaits ?? []))[0]
      if (far) return { run, needs, ...(date === NEVER ? {} : { until: date }), ...(awaits ? { awaits: awaits.what } : {}) }
      const key = (need: NeedItem) => `${need.run}/${need.node}/${need.index ?? ""}/${need.request.since}`
      const held = options.holds && needs.some((need) => need.request.kind === "tool")
      const { people } = projectConfig(root)
      const me = people && whoTypes(root, people)
      const next = needs.find((need) => !told.has(key(need)) && (!people || forMe(people, need.request, me ?? "")))
      const gesture = options.decide && next ? await (options.ask ? options.ask(needs) : ask(context, next, signal)) : undefined
      if (gesture) {
        const refused = await options.decide!(gesture)
        if (refused) context.err(refused)
      } else if (!held) return { run, needs }
      else if (next) {
        told.add(key(next))
        print(`the step waits while you are asked; answer in another terminal: ${options.holds!(next)}`)
      }
      steady = 0
    }
    if (signal.aborted) return { run, needs }
    if (!alive) return { run, needs, lost: true, seen }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
