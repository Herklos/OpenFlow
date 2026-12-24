// `openflow run`: with its own host when none is running, else through the inbox.
import { missingRecord } from "../records/inputs.ts"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { problemsOf } from "../def/auto/warnings.ts"
import { checkInputs, loadFlows } from "../def/index.ts"
import { hostStatus } from "../host/index.ts"
import { gestureResult, newId, sendGesture } from "../host/inbox.ts"
import type { FlowDef, Gesture, InputSpec, Json } from "../types.ts"
import { CliError, formatProblem, oneLine, pairs, parse, pickFlow, projectConfig, projectRoot, QUEUED, USAGE, type Command, type Context } from "./common.ts"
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
    const notes = [spec.format ? `${spec.type} (${spec.format}${spec.unit ? `, ${spec.unit}` : ""})` : `${spec.type}${spec.unit ? ` (${spec.unit})` : ""}`, needed(spec) ? "required" : "", spec.default === undefined ? "" : `default ${oneLine(JSON.stringify(spec.default), 40)}`, spec.enum ? `one of ${oneLine(JSON.stringify(spec.enum), 80)}` : ""]
    const words = [spec.title, spec.description].filter((w): w is string => !!w).map((w) => oneLine(w))
    return `  ${name.padEnd(width)}  ${notes.filter(Boolean).join(", ")}${words.length ? `  ${words.join(": ")}` : ""}`
  })
  return [`usage: openflow run ${def.name} ${line}`.trimEnd(), ...about].join("\n")
}

export const run: Command = async (context, argv) => {
  const args = parse(argv, { input: "list", "input-file": "string", title: "string", detach: "boolean", json: "boolean" }, 1, Infinity, USAGE.run)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const [name, ...assigned] = args.args as [string, ...string[]]
  const flow = pickFlow(loadFlows(root, config), name)
  const errors = problemsOf(root, flow).filter((p) => p.severity === "error")
  if (!flow.def || errors.length) throw new CliError(errors.map((p) => formatProblem(flow.file, p)).join("\n"))
  const raw = { ...inputsOf(context, args.text("input-file"), args.list("input")), ...pairs(assigned, "an input") }
  const checked = checkInputs(flow.def, raw)
  if (checked.problems.length) throw new CliError([...checked.problems.map((p) => `${p.path}: ${p.message}`), flowUsage(flow.def)].join("\n"))

  const missing = missingRecord(root, flow.def.inputs, checked.inputs)
  if (missing) throw new CliError(`inputs.${missing.name}: ${missing.message}\nopenflow records ${flow.def.inputs[missing.name]!.kind} lists them`)

  const id = newId()
  const title = args.text("title")
  const gesture: Gesture = { type: "start", flow: name, inputs: checked.inputs, run: id, ...(title === undefined ? {} : { title }) }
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
