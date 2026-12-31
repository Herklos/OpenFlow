// `openflow run`: with its own host when none is running, else through the inbox.
import { signed } from "../people/me.ts"
import { peopleFields } from "../people/may.ts"
import { offeredStart } from "../host/triggers/refused.ts"
import { familyWarnings, independenceNotes } from "../catalog/check.ts"
import { limitNote } from "../records/limits/limits.ts"
import { missingRecord, notOffered } from "../records/inputs.ts"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { problemsOf } from "../def/auto/warnings.ts"
import { checkInputs, loadFlows } from "../def/index.ts"
import { hostStatus } from "../host/index.ts"
import { gestureResult, newId, sendGesture } from "../host/inbox.ts"
import { listRuns } from "../run/read.ts"
import { costText, flowCosts } from "../stats/cost.ts"
import { durationText, flowDurations } from "../stats/duration.ts"
import type { FlowDef, Gesture, InputSpec, Json, LoadedFlow } from "../types.ts"
import { runDry } from "./ops/dry.ts"
import { CliError, formatNote, formatProblem, oneLine, pairs, parse, pickFlow, projectConfig, projectRoot, QUEUED, runningRoot, USAGE, type Command, type Context } from "./common.ts"
import { carry, openHost } from "./hosting.ts"

function inputsOf(context: Context, file: string | undefined, flags: string[]): Record<string, Json> {
  let base: Record<string, Json> = {}
  if (file !== undefined) {
    let value: unknown
    try { value = JSON.parse(readFileSync(resolve(context.cwd, file), "utf8")) } catch (e) { throw new CliError(`--input-file ${file}: ${(e as Error).message}`) }
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliError(`--input-file ${file}: needs a JSON object`)
    base = value as Record<string, Json>
  }
  return { ...base, ...pairs(flags, "--input") }
}

/** The usage line of one flow, with what each input takes. */
function flowUsage(def: FlowDef): string {
  const entries = Object.entries(def.inputs)
  const needed = (spec: InputSpec) => spec.required && spec.default === undefined
  const line = entries.map(([name, spec]) => (needed(spec) ? `${name}=<${spec.type}>` : `[${name}=<${spec.type}>]`)).join(" ")
  const width = Math.max(0, ...entries.map(([name]) => name.length))
  const about = entries.map(([name, spec]) => {
    const notes = [spec.format ? `${spec.type} (${spec.format}${spec.unit ? `, ${spec.unit}` : ""})` : `${spec.type}${spec.unit ? ` (${spec.unit})` : ""}${limitNote(spec)}`, needed(spec) ? "required" : "", spec.default === undefined ? "" : `default ${oneLine(JSON.stringify(spec.default), 40)}`, spec.enum ? `one of ${oneLine(JSON.stringify(spec.enum), 80)}` : ""]
    const words = [spec.title, spec.description].filter((w): w is string => !!w).map((w) => oneLine(w))
    return `  ${name.padEnd(width)}  ${notes.filter(Boolean).join(", ")}${words.length ? `  ${words.join(": ")}` : ""}`
  })
  return [`usage: openflow run ${def.name} ${line}`.trimEnd(), ...about].join("\n")
}

const EXAMPLES: Record<string, string> = { date: "2026-01-31", datetime: "2026-01-31T09:00", email: "name@example.com", url: "https://example.com", duration: "3600" }

function example(name: string, spec: InputSpec): string {
  const value = spec.default ?? spec.enum?.[0] ?? EXAMPLES[spec.format ?? ""] ?? (spec.kind ? `<${spec.kind} id>` : { string: "...", number: Math.max(spec.min ?? 10, Math.min(10, spec.max ?? 10)), boolean: true, json: spec.format === "list" ? ["a"] : {}, table: [] }[spec.type])
  const text = typeof value === "string" ? value : JSON.stringify(value)
  return `${name}=${/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`}`
}

/** `run <flow> --help`; false when the arguments name no flow of this project, for the general help. */
export function flowHelp(context: Context, argv: string[]): boolean {
  let root: string
  try { root = projectRoot(context.cwd) } catch { return false }
  const def = loadFlows(root, projectConfig(root)).find((f) => argv.includes(f.name))?.def
  if (!def) return false
  const needed = Object.entries(def.inputs).filter(([, spec]) => spec.required && spec.default === undefined)
  const words = [def.title, def.description].filter((w): w is string => !!w).map((w) => oneLine(w))
  const rest = Object.keys(def.inputs).length ? [] : ["it takes no inputs"]
  context.out([...words, flowUsage(def), ...rest, "", `example: openflow run ${[def.name, ...needed.map(([name, spec]) => example(name, spec))].join(" ")}`, `options: openflow ${USAGE.run}`].join("\n"))
  return true
}

function withSubflows(flows: LoadedFlow[], first: LoadedFlow): LoadedFlow[] {
  const found = new Set([first])
  for (const flow of found) for (const node of flow.def?.nodes ?? []) {
    const below = node.type === "flow" ? flows.find((f) => f.name === node.flow) : undefined
    if (below) found.add(below)
  }
  return [...found]
}

export const run: Command = async (context, argv) => {
  const args = parse(argv, { input: "list", "input-file": "string", title: "string", detach: "boolean", dry: "boolean", answer: "list", json: "boolean" }, 1, Infinity, USAGE.run, { input: "i" })
  const root = runningRoot(context)
  const config = projectConfig(root)
  const [name, ...assigned] = args.args as [string, ...string[]]
  const flows = loadFlows(root, config)
  const flow = pickFlow(flows, name)
  const errors = problemsOf(root, flow).filter((p) => p.severity === "error")
  if (!flow.def || errors.length) throw new CliError(errors.map((p) => formatProblem(flow.file, p)).join("\n"))
  const raw = { ...inputsOf(context, args.text("input-file"), args.list("input")), ...pairs(assigned, "an input") }
  const checked = checkInputs(flow.def, raw)
  if (checked.problems.length) throw new CliError([...checked.problems.map((p) => `${p.path}: ${p.message}`), flowUsage(flow.def)].join("\n"))

  // A dry run takes any text.
  const { problem } = peopleFields(args.flag("dry") ? undefined : config.people, flow.def.inputs, checked.inputs)
  if (problem && !offeredStart(root, flow.name, flow.def.inputs, checked.inputs)) throw new CliError(`inputs.${problem.name}: ${problem.message}\nopenflow people lists them`)

  const missing = missingRecord(root, flow.def.inputs, checked.inputs)
  if (missing) throw new CliError(`inputs.${missing.name}: ${missing.message}\nopenflow records ${flow.def.inputs[missing.name]!.kind} lists them`)

  const left = notOffered(root, flow.def.inputs, checked.inputs)
  if (left) throw new CliError(`record_not_offered: inputs.${left.name}: ${left.message}\nopenflow records ${flow.def.inputs[left.name]!.kind} lists them`)

  // Said before anything is spent: the run would end at that step.
  for (const each of withSubflows(flows, flow)) {
    for (const p of familyWarnings(root, config, each)) context.err(formatProblem(each.file, p))
    for (const note of independenceNotes(root, config, each)) context.err(formatNote(each.file, note))
  }

  const runs = listRuns(root)
  const cost = flowCosts(runs).get(name)
  if (cost) context.err(`${name} costs ${costText(cost)}`)
  const duration = flowDurations(root, runs).get(name)
  if (duration) context.err(`${name} ${durationText(duration)}, without waiting for people`)

  if (args.flag("dry")) {
    if (args.flag("detach")) throw new CliError("--dry and --detach do not go together: the copy a dry run works in is removed when it ends")
    return runDry(context, { root, config, flow, reached: withSubflows(flows, flow), inputs: checked.inputs, answers: args.list("answer"), json: args.flag("json") })
  }
  if (args.list("answer").length) throw new CliError("--answer goes with --dry")

  const id = newId()
  const title = args.text("title")
  const gesture: Gesture = signed(root, { type: "start", flow: name, inputs: checked.inputs, run: id, ...(title === undefined ? {} : { title }) })
  const json = args.flag("json")

  const host = args.flag("detach") ? undefined : await openHost(context, root)
  if (!host) {
    const running = hostStatus(root).running
    const sent = sendGesture(root, gesture)
    const result = running ? await gestureResult(root, sent.id, 15_000) : undefined
    if (result && !result.ok) throw new CliError(result.message)
    if (!running || (args.flag("detach") && !result)) {
      context.out(json ? JSON.stringify({ run: id, status: "queued" }) : id)
      context.err(running ? "queued: the host has not answered yet" : QUEUED)
      return 2
    }
    if (args.flag("detach")) {
      context.out(json ? JSON.stringify({ run: id, status: "started" }) : id)
      return 0
    }
  }
  return carry(context, { root, id, host, gesture, header: `${id} ${name}`, json })
}
