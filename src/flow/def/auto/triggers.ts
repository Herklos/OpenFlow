// The `triggers` list of a flow: schedules, the end of other runs, moves of a git branch, new files, webhooks and records.
import type { Json, KindDef, Trigger } from "../../types.ts"
import { secretStates } from "../../connect/secrets.ts"
import { at, didYouMean, duration, ID, knownKeys, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"
import { references } from "../expr-parse.ts"
import { checkInputs, matchesType } from "../output.ts"
import type { NodeContext } from "../nodes.ts"
import type { RefContext } from "../refs.ts"
import { segments } from "../template.ts"
import { formatProblem } from "../value/look.ts"
import { onPoll, POLL_KEYS } from "./poll.ts"
import { DURATION } from "./timing.ts"
import { RESERVED } from "../../records/fields.ts"
import { unknownFields } from "../../records/query.ts"
import { loadKinds } from "../../records/kinds.ts"

export const TRIGGER_KEYS = {
  schedule: ["type", "every", "every_ms", "cron", "while_waiting", "inputs"],
  flow: ["type", "flow", "flows", "on", "when", "inputs"],
  git: ["type", "branch", "paths", "inputs"],
  files: ["type", "paths", "on", "inputs"],
  webhook: ["type", "secret", "inputs"],
  occurrence: ["type", "kind", "before", "inputs"],
  record: ["type", "kind", "on", "when", "inputs"],
}
type Root = "run" | "git" | "file" | "request" | "item" | "result" | "inputs" | "record" | "occurrence"
const SEES: Record<Root, string[]> = { run: ["id", "flow", "status", "inputs", "outputs", "error", "cost_usd"], git: ["branch", "before", "after"], file: ["path", "name"], request: ["body", "query"], item: [], result: [], inputs: [], record: [], occurrence: [] }
const BRANCH = /^(?![-/.])(?!.*(\.\.|\/\/|@\{))[^\s~^:?*[\\]+(?<![/.])$/

/** An expression of an event trigger sees one name only. */
export function checkScoped(ctx: RefContext, path: string, expression: string, root: Root | readonly Root[]) {
  const roots = [root].flat()
  let found: string[]
  try { found = references(expression) } catch (e) { return ctx.problems.error(path, (e as Error).message) }
  for (const ref of found) {
    const [head = "", field] = ref.split(".")
    const seen = roots.find((one) => one === head)
    if (!seen) ctx.problems.error(path, `unknown name "${head}": this trigger sees only ${roots.map((one) => `\`${one}\``).join(" and ")}`)
    // An item and a result are whatever the connection gives.
    else if (field !== undefined && SEES[seen].length && !SEES[seen].includes(field)) ctx.problems.error(path, `${seen} has no "${field}"; use ${SEES[seen].join(", ")}`)
  }
}

/** Inputs given by an event: templates are checked for what they read, literals for their type. */
export function checkEventInputs(ctx: RefContext, path: string, inputs: Record<string, Json>, root: Root | readonly Root[]) {
  const walk = (where: string, value: Json): boolean => {
    if (Array.isArray(value)) return value.map((item, i) => walk(at(where, i), item)).includes(true)
    if (isObject(value)) return Object.entries(value).map(([key, item]) => walk(at(where, key), item)).includes(true)
    if (typeof value !== "string" || !value.includes("{{")) return false
    try {
      for (const part of segments(value)) if ("expr" in part) checkScoped(ctx, where, part.expr, root)
    } catch (e) { ctx.problems.error(where, (e as Error).message) }
    return true
  }
  for (const [name, value] of Object.entries(inputs)) {
    const where = at(path, `inputs.${name}`)
    const spec = Object.hasOwn(ctx.inputs, name) ? ctx.inputs[name]! : undefined
    if (!spec) ctx.problems.error(where, `unknown input${didYouMean(name, Object.keys(ctx.inputs))}`)
    else if (!walk(where, value) && value !== null) {
      const unfit = formatProblem(spec, value)
      if (typeof value !== "string" && !matchesType(spec.type, value)) ctx.problems.error(where, `expected ${spec.type}`)
      else if (unfit) ctx.problems.error(where, unfit)
    }
  }
  for (const [name, spec] of Object.entries(ctx.inputs)) {
    if (spec.required && spec.default === undefined && (!Object.hasOwn(inputs, name) || inputs[name] === null)) ctx.problems.error(at(path, `inputs.${name}`), "is required")
  }
}

function schedule(ctx: RefContext, path: string, reader: Reader): Trigger {
  const { problems } = ctx
  const every = duration(reader, "every")
  const cron = reader.string("cron")
  const timed = reader.get("every") !== undefined || reader.get("every_ms") !== undefined
  if (timed === (reader.get("cron") !== undefined)) problems.error(path, "needs exactly one of `every` and `cron`")
  if (every === 0) problems.error(at(path, "every"), "must be more than zero")
  if (cron !== undefined && cron.trim().split(/\s+/).length !== 5) problems.error(at(path, "cron"), "must have five fields")
  const trigger: Trigger = { type: "schedule", inputs: reader.object("inputs") ?? {} }
  if (every !== undefined) trigger.every_ms = every
  if (cron !== undefined) trigger.cron = cron
  const waiting = reader.oneOf("while_waiting", ["start"] as const)
  if (waiting) trigger.while_waiting = waiting
  for (const problem of checkInputs(ctx, trigger.inputs).problems) problems.error(at(path, problem.path), problem.message)
  return trigger
}

function afterFlow(ctx: RefContext, path: string, reader: Reader): Trigger {
  const { problems } = ctx
  const one = reader.string("flow")
  const many = reader.strings("flows")
  if ((reader.get("flow") === undefined) === (reader.get("flows") === undefined)) problems.error(path, "needs exactly one of `flow` and `flows`")
  const flows = one !== undefined ? [one] : many ?? []
  if (many && !many.length) problems.error(at(path, "flows"), "must name at least one flow")
  for (const name of flows) if (!ID.test(name)) problems.error(at(path, one !== undefined ? "flow" : "flows"), `invalid flow name "${name}"`)
  const inputs = reader.object("inputs") ?? {}
  const trigger: Trigger = { type: "flow", flows, on: reader.oneOf("on", ["succeeded", "failed", "finished"] as const) ?? "succeeded", inputs }
  const when = reader.string("when")
  if (when !== undefined) {
    checkScoped(ctx, at(path, "when"), when, "run")
    trigger.when = when
  }
  checkEventInputs(ctx, path, inputs, "run")
  return trigger
}

function onGit(ctx: RefContext, path: string, reader: Reader): Trigger {
  const inputs = reader.object("inputs") ?? {}
  const trigger: Trigger = { type: "git", inputs }
  const branch = reader.string("branch")
  if (branch !== undefined) {
    if (!BRANCH.test(branch)) ctx.problems.error(at(path, "branch"), `not a branch name: "${branch}"`)
    trigger.branch = branch
  }
  const paths = reader.strings("paths")
  if (paths !== undefined) {
    if (!paths.length || paths.some((glob) => !glob)) ctx.problems.error(at(path, "paths"), "must be a non-empty list of globs")
    trigger.paths = paths
  }
  checkEventInputs(ctx, path, inputs, "git")
  return trigger
}

function onFiles(ctx: RefContext, path: string, reader: Reader): Trigger {
  const inputs = reader.object("inputs") ?? {}
  const paths = reader.strings("paths") ?? []
  if (!paths.length) ctx.problems.error(at(path, "paths"), "needs a non-empty list of globs, such as [inbox/**]")
  for (const glob of paths) {
    if (!glob || /^[/\\]|^[A-Za-z]:/.test(glob) || glob.split("/").some((part) => part.startsWith("."))) {
      ctx.problems.error(at(path, "paths"), `"${glob}" must be a path inside the project without dot files or ".."`)
    }
  }
  checkEventInputs(ctx, path, inputs, "file")
  return { type: "files", paths, on: reader.oneOf("on", ["added", "changed"] as const) ?? "added", inputs }
}

function onWebhook(ctx: NodeContext, path: string, reader: Reader): Trigger {
  const inputs = reader.object("inputs") ?? {}
  const secret = reader.string("secret") ?? ""
  const known = ctx.config.secrets ?? {}
  const where = at(path, "secret")
  if (!secret) ctx.problems.error(where, "is required: the name of an entry under `secrets:` in config.yaml")
  else if (!Object.hasOwn(known, secret)) {
    ctx.problems.error(where, `config.yaml has no secret "${secret}"${didYouMean(secret, Object.keys(known))}: add secrets: { ${secret}: { env: NAME } }`)
  } else {
    const state = secretStates(ctx.root, ctx.config).find((one) => one.name === secret)!
    if ("problem" in state) ctx.problems.warn(where, `${state.env} ${state.problem}. Every call is refused until then`)
  }
  checkEventInputs(ctx, path, inputs, "request")
  return { type: "webhook", secret, inputs }
}

function onOccurrence(ctx: NodeContext, path: string, reader: Reader): Trigger {
  const inputs = reader.object("inputs") ?? {}
  const trigger: Trigger = { type: "occurrence", kind: reader.string("kind") ?? "", inputs }
  const kinds = loadKinds(ctx.root)
  const found = kinds.find((k) => k.name === trigger.kind)
  const repeating = kinds.filter((k) => k.def?.repeat).map((k) => k.name)
  const where = at(path, "kind")
  if (!trigger.kind) ctx.problems.error(where, "is required: a kind with `repeat:`")
  else if (!found) ctx.problems.error(where, `unknown kind "${trigger.kind}"${didYouMean(trigger.kind, repeating)}: it is defined in .flows/kinds/${trigger.kind}.yaml`)
  else if (!found.def) ctx.problems.error(where, `kind "${trigger.kind}" is invalid: see openflow validate`)
  else if (!found.def.repeat) ctx.problems.error(where, `kind "${trigger.kind}" does not repeat: add \`repeat: {from, every}\` to .flows/kinds/${trigger.kind}.yaml`)
  const before = reader.get("before")
  if (before !== undefined) {
    if (typeof before === "string" && DURATION.test(before.trim())) trigger.before = before.trim()
    else ctx.problems.error(at(path, "before"), 'must be how long before the date, such as "3d" or "2wd"')
  }
  checkEventInputs(ctx, path, inputs, ["record", "occurrence"])
  for (const [name, value] of Object.entries(inputs)) {
    if (ctx.inputs[name]?.format !== "datetime" || typeof value !== "string" || !/^\s*\{\{\s*occurrence\s*\}\}\s*$/.test(value)) continue
    const from = found?.def?.repeat?.from ?? "first"
    ctx.problems.error(at(path, `inputs.${name}`), `takes a date and time, and \`occurrence\` is a day: add the time, such as "{{ occurrence }}{{ slice(record.${from}, 10, 16) }}"`)
  }
  checkFields(ctx, path, found?.def, inputs)
  return trigger
}

function checkFields(ctx: NodeContext, path: string, def: KindDef | undefined, inputs: Record<string, Json>) {
  if (!def) return
  for (const [name, value] of Object.entries(inputs)) {
    for (const unknown of fieldsRead(value).filter((field) => !RESERVED.includes(field) && field !== "title" && field !== "status" && !Object.hasOwn(def.fields, field))) {
      ctx.problems.error(at(path, `inputs.${name}`), `kind "${def.name}" has no field "${unknown}"${didYouMean(unknown, Object.keys(def.fields))}`)
    }
  }
}

function onRecord(ctx: NodeContext, path: string, reader: Reader): Trigger {
  const { problems } = ctx
  const inputs = reader.object("inputs") ?? {}
  const kind = reader.string("kind") ?? ""
  const when = reader.string("when")
  const on = reader.oneOf("on", ["becomes", "created", "changed"] as const) ?? (reader.get("when") === undefined ? "created" : "becomes")
  const kinds = loadKinds(ctx.root)
  const found = kinds.find((k) => k.name === kind)
  if (!kind) problems.error(at(path, "kind"), "is required: a kind of .flows/kinds")
  else if (!found) problems.error(at(path, "kind"), `unknown kind "${kind}"${didYouMean(kind, kinds.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
  if (when !== undefined) {
    checkScoped(ctx, at(path, "when"), when, "record")
    let unknown: string | undefined
    try { unknown = found?.def && unknownFields(when, [found.def]) } catch { /* reported above */ }
    if (unknown) problems.error(at(path, "when"), unknown)
  } else if (on === "becomes") problems.error(at(path, "on"), "becomes needs `when`, such as record.status == 'approved'")
  checkEventInputs(ctx, path, inputs, "record")
  checkFields(ctx, path, found?.def, inputs)
  return { type: "record", kind, on, ...(when === undefined ? {} : { when }), inputs }
}

/** The `record.<name>` a template reads. */
function fieldsRead(value: Json): string[] {
  if (typeof value !== "string" || !value.includes("{{")) return []
  try {
    return segments(value).flatMap((part) => ("expr" in part ? references(part.expr) : [])).flatMap((ref) => (ref.startsWith("record.") ? [ref.split(".")[1]!] : []))
  } catch { return [] }
}

const PARSERS = { schedule, flow: afterFlow, git: onGit, files: onFiles, webhook: onWebhook, poll: onPoll, occurrence: onOccurrence, record: onRecord }

export function parseTriggers(ctx: NodeContext, raw: Json | undefined): Trigger[] {
  const { problems } = ctx
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    problems.error("triggers", "must be a list")
    return []
  }
  if (raw.filter((item) => isObject(item) && item.type === "webhook").length > 1) problems.error("triggers", "a flow has one webhook address: keep one webhook trigger")
  return raw.flatMap((item, i): Trigger[] => {
    const path = `triggers.${i}`
    if (!isObject(item)) {
      problems.error(path, "must be a map")
      return []
    }
    const type = item.type
    if (typeof type !== "string" || !Object.hasOwn(PARSERS, type)) {
      problems.error(at(path, "type"), "must be schedule, flow, git, files, webhook, poll, occurrence or record")
      return []
    }
    const known = type as keyof typeof PARSERS
    knownKeys(problems, path, item, known === "poll" ? POLL_KEYS : TRIGGER_KEYS[known])
    return [PARSERS[known](ctx, path, new Reader(problems, path, item))]
  })
}
