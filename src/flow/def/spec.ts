import { columns } from "../files/table/columns.ts"
import { limitProblem } from "../records/limits/limits.ts"
import type { HumanOption, InputSpec, Json, OutputSchema, Retry } from "../types.ts"
import { at, duration, ID, knownKeys, type Problems, Reader } from "./check.ts"
import { equal, isObject } from "./expr-eval.ts"
import { matchesType } from "./output.ts"
import { formatProblem, looks } from "./value/look.ts"

/** A default that is rendered when a question is asked. */
export const isTemplated = (value: Json | undefined): boolean => value !== undefined && JSON.stringify(value).includes("{{")

const TYPES = ["string", "number", "boolean", "json"] as const
/** A `table` is something a person corrects: only the fields of a question, which are those with templates. */
const FIELD_TYPES = [...TYPES, "table"] as const

/** `inputs` and human `fields`. With `template`, a default may be a template, which it checks. */
export function inputSpecs(problems: Problems, path: string, value: Record<string, Json>, template?: (path: string, value: Json) => void): Record<string, InputSpec> {
  return Object.fromEntries(Object.entries(value).map(([name, written]): [string, InputSpec] => {
    // `q: string` is `q: { type: string }`.
    const types: readonly InputSpec["type"][] = template ? FIELD_TYPES : TYPES
    const raw = types.includes(written as InputSpec["type"]) ? { type: written } : written
    const where = at(path, name)
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) || name === "__proto__") problems.error(where, `invalid name "${name}"`)
    if (!isObject(raw)) {
      problems.error(where, `must be a type (${types.join(", ")}) or a map such as {type: string}`)
      return [name, { type: "string" }]
    }
    knownKeys(problems, where, raw, ["type", "title", "format", "unit", "items", "description", "required", "default", "enum", "kind", "person", "like", "when", "personal", "columns", "min", "max"])
    const reader = new Reader(problems, where, raw)
    const type = reader.oneOf("type", types) ?? "string"
    if (reader.get("type") === undefined) problems.error(at(where, "type"), "is required")
    const spec: InputSpec = { type, ...looks(reader, type, "json") }
    if (type === "table") {
      spec.columns = columns(reader, at(where, "columns"))
      if (reader.get("columns") === undefined) problems.error(at(where, "columns"), "a table needs `columns`: names, or a map of name to type")
      if (reader.get("enum") !== undefined) problems.error(at(where, "enum"), "a table has no `enum`")
    } else if (reader.get("columns") !== undefined) problems.error(at(where, "columns"), "only goes with `type: table`")
    const items = reader.strings("items")
    if (items !== undefined) {
      if (spec.format !== "list") problems.error(at(where, "items"), "only goes with `format: list`")
      else if (!items.length) problems.error(at(where, "items"), "must be a non-empty list of strings")
      else spec.items = items
    }
    const kind = reader.string("kind")
    if (kind !== undefined) {
      if (type !== "string" || spec.format || reader.get("enum") !== undefined) problems.error(at(where, "kind"), "goes with `type: string` alone: the value is the id of a record")
      spec.kind = kind
    }
    if (reader.boolean("person")) {
      if (path === "fields") problems.error(at(where, "person"), "only goes on the inputs of a flow and the fields of a question, not on the fields of a kind")
      else if (type !== "string" || spec.format || kind !== undefined || reader.get("enum") !== undefined) problems.error(at(where, "person"), "goes with `type: string` alone: the value is the id of a person")
      spec.person = true
    }
    if (reader.boolean("like")) {
      if (kind === undefined) problems.error(at(where, "like"), "only goes with `kind`")
      spec.like = true
    }
    const when = reader.string("when")
    if (when !== undefined) {
      if (kind === undefined) problems.error(at(where, "when"), "only goes with `kind`")
      spec.when = when
    }
    limits(reader, where, spec)
    const description = reader.string("description")
    if (description !== undefined) spec.description = description
    if (reader.boolean("personal")) spec.personal = true
    const required = reader.boolean("required")
    if (required !== undefined) spec.required = required
    const options = reader.get("enum")
    if (options !== undefined) {
      if (!Array.isArray(options) || !options.length || !options.every((option) => matchesType(type, option))) problems.error(at(where, "enum"), `must be a non-empty list of ${type} values`)
      else {
        const bad = options.map((option) => formatProblem({ format: spec.format, required: true }, option) ?? limitProblem(spec, option)).find(Boolean)
        if (bad) problems.error(at(where, "enum"), bad)
        else spec.enum = options
      }
    }
    const fallback = reader.get("default")
    if (template && isTemplated(fallback)) {
      template(at(where, "default"), fallback!)
      spec.default = fallback
    } else if (fallback !== undefined) {
      if (!matchesType(type, fallback)) problems.error(at(where, "default"), `must be a ${type}`)
      else if (spec.enum && !spec.enum.some((option) => equal(option, fallback))) problems.error(at(where, "default"), "must be one of the enum values")
      else if (formatProblem(spec, fallback) ?? limitProblem(spec, fallback)) problems.error(at(where, "default"), (formatProblem(spec, fallback) ?? limitProblem(spec, fallback))!)
      else spec.default = fallback
    }
    return [name, spec]
  }))
}

function limits(reader: Reader, where: string, spec: InputSpec) {
  for (const key of ["min", "max"] as const) {
    const value = reader.get(key)
    if (value === undefined) continue
    if (spec.type !== "number") reader.problems.error(at(where, key), "only goes with `type: number`")
    else if (typeof value !== "number" || !Number.isFinite(value)) reader.problems.error(at(where, key), "must be a number")
    else spec[key] = value
  }
  if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) reader.problems.error(at(where, "max"), `is below \`min\` (${spec.min}): no value would fit`)
}

export function outputSchema(problems: Problems, path: string, raw: Json, depth = 0): OutputSchema | undefined {
  if (!isObject(raw)) return void problems.error(path, "must be a map such as {type: object}")
  if (depth > 20) return void problems.error(path, "is nested too deeply")
  knownKeys(problems, path, raw, ["type", "title", "format", "unit", "properties", "required", "items", "enum", "description"])
  const reader = new Reader(problems, path, raw)
  const type = reader.oneOf("type", ["object", "array", "string", "number", "boolean"] as const)
  if (!type) {
    if (reader.get("type") === undefined) problems.error(at(path, "type"), "is required")
    return undefined
  }
  const schema: OutputSchema = { type, ...looks(reader, type, "array") }
  const description = reader.string("description")
  if (description !== undefined) schema.description = description
  const required = reader.strings("required")
  if (required) schema.required = required
  const options = reader.get("enum")
  if (Array.isArray(options) && options.length) schema.enum = options
  else if (options !== undefined) problems.error(at(path, "enum"), "must be a non-empty list")
  const properties = reader.object("properties")
  if (properties) {
    schema.properties = Object.fromEntries(Object.entries(properties).flatMap(([name, child]) => {
      const parsed = outputSchema(problems, at(at(path, "properties"), name), child, depth + 1)
      return parsed ? [[name, parsed]] : []
    }))
  }
  const items = reader.get("items")
  if (items !== undefined) {
    const parsed = outputSchema(problems, at(path, "items"), items, depth + 1)
    if (parsed) schema.items = parsed
  }
  return schema
}

export function retry(reader: Reader): Retry {
  const result: Retry = { max: 0, delay_ms: 1000, backoff: 2 }
  const raw = reader.get("retry")
  const path = at(reader.path, "retry")
  if (raw === undefined) return result
  if (!isObject(raw)) {
    result.max = reader.int("retry", 0) ?? 0
    return result
  }
  knownKeys(reader.problems, path, raw, ["max", "delay", "delay_ms", "backoff"])
  const inner = new Reader(reader.problems, path, raw)
  result.max = inner.int("max", 0) ?? 0
  result.delay_ms = duration(inner, "delay") ?? result.delay_ms
  const backoff = inner.get("backoff")
  if (typeof backoff === "number" && backoff >= 1) result.backoff = backoff
  else if (backoff !== undefined) reader.problems.error(at(path, "backoff"), "must be a number of at least 1")
  return result
}

/** `approvals: 2`, or `{ of: 2, alone: true }`. One person is what an option takes anyway. */
function approvalsSpec(reader: Reader): Pick<HumanOption, "approvals" | "alone"> {
  const raw = reader.get("approvals")
  const map = isObject(raw) ? new Reader(reader.problems, at(reader.path, "approvals"), raw) : undefined
  if (map) {
    knownKeys(map.problems, map.path, raw as Record<string, Json>, ["of", "alone"])
    if (map.get("of") === undefined) map.problems.error(at(map.path, "of"), "is required")
  }
  const approvals = map ? map.int("of", 1) : reader.int("approvals", 1)
  const alone = map?.boolean("alone")
  return approvals !== undefined && approvals > 1 ? { approvals, ...(alone ? { alone } : {}) } : {}
}

export function humanOptions(reader: Reader): HumanOption[] {
  const raw = reader.get("options")
  const path = at(reader.path, "options")
  if (raw === undefined) return [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }]
  if (!Array.isArray(raw) || !raw.length) {
    reader.problems.error(path, "must be a non-empty list")
    return []
  }
  const seen = new Set<string>()
  return raw.flatMap((item, i): HumanOption[] => {
    const where = at(path, i)
    let option: HumanOption | undefined
    if (typeof item === "string") option = { id: item, label: item }
    else if (isObject(item)) {
      knownKeys(reader.problems, where, item, ["id", "label", "description", "recommended", "when", "requires", "approvals"])
      const inner = new Reader(reader.problems, where, item)
      const id = inner.string("id")
      if (id !== undefined) {
        option = { id, label: inner.string("label") ?? id }
        const description = inner.string("description")
        if (description !== undefined) option.description = description
        const recommended = inner.boolean("recommended")
        if (recommended !== undefined) option.recommended = recommended
        const when = inner.string("when")
        if (when !== undefined) option.when = when
        const requires = inner.strings("requires")
        if (requires !== undefined) option.requires = requires
        Object.assign(option, approvalsSpec(inner))
      }
    }
    if (!option?.id) reader.problems.error(where, "needs a string, or a map with an id")
    else if (seen.has(option.id)) reader.problems.error(where, `duplicate option "${option.id}"`)
    else {
      seen.add(option.id)
      return [option]
    }
    return []
  })
}

export const validId = (id: string): boolean => ID.test(id)
