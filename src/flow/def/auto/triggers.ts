// The `triggers` list of a flow: schedules, the end of other runs, and moves of a git branch.
import type { Json, Trigger } from "../../types.ts"
import { at, duration, ID, knownKeys, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"
import { references } from "../expr-parse.ts"
import { checkInputs, matchesType } from "../output.ts"
import type { RefContext } from "../refs.ts"
import { segments } from "../template.ts"
import { formatProblem } from "../value/look.ts"

const KEYS = {
  schedule: ["type", "every", "every_ms", "cron", "inputs"],
  flow: ["type", "flow", "flows", "on", "when", "inputs"],
  git: ["type", "branch", "paths", "inputs"],
}
const SEES: Record<"run" | "git", string[]> = { run: ["id", "flow", "status", "inputs", "outputs", "error"], git: ["branch", "before", "after"] }
const BRANCH = /^(?![-/.])(?!.*(\.\.|\/\/|@\{))[^\s~^:?*[\\]+(?<![/.])$/

/** An expression of a flow or git trigger sees one name only. */
function checkScoped(ctx: RefContext, path: string, expression: string, root: "run" | "git") {
  let found: string[]
  try { found = references(expression) } catch (e) { return ctx.problems.error(path, (e as Error).message) }
  for (const ref of found) {
    const [head = "", field] = ref.split(".")
    if (head !== root) ctx.problems.error(path, `unknown name "${head}": this trigger sees only \`${root}\``)
    else if (field !== undefined && !SEES[root].includes(field)) ctx.problems.error(path, `${root} has no "${field}"; use ${SEES[root].join(", ")}`)
  }
}

/** Inputs given by an event: templates are checked for what they read, literals for their type. */
function checkEventInputs(ctx: RefContext, path: string, inputs: Record<string, Json>, root: "run" | "git") {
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
    if (!spec) ctx.problems.error(where, "unknown input")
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

const PARSERS = { schedule, flow: afterFlow, git: onGit }

export function parseTriggers(ctx: RefContext, raw: Json | undefined): Trigger[] {
  const { problems } = ctx
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    problems.error("triggers", "must be a list")
    return []
  }
  return raw.flatMap((item, i): Trigger[] => {
    const path = `triggers.${i}`
    if (!isObject(item)) {
      problems.error(path, "must be a map")
      return []
    }
    const type = item.type
    if (type !== "schedule" && type !== "flow" && type !== "git") {
      problems.error(at(path, "type"), "must be schedule, flow or git")
      return []
    }
    knownKeys(problems, path, item, KEYS[type])
    return [PARSERS[type](ctx, path, new Reader(problems, path, item))]
  })
}
