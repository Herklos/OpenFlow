import type { FlowDef, InputSpec, Json, OutputSchema, Problem } from "../types.ts"
import { equal, isObject } from "./expr-eval.ts"
import { didYouMean } from "./functions/suggest.ts"
import { limitProblem } from "../records/limits/limits.ts"
import { formatProblem } from "./value/look.ts"

const typeName = (value: Json): string => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value)

/** `formats`: also hold a model to `date`, `datetime`, `email` and `url`, so it is asked again before anything relies on them. */
export function validateOutput(schema: OutputSchema, value: Json, { formats = false } = {}): string[] {
  const errors: string[] = []
  const check = (s: OutputSchema, v: Json, path: string, depth: number, required: boolean): void => {
    if (errors.length >= 50 || depth > 50) return
    if (typeName(v) !== s.type) { errors.push(`${path}: expected ${s.type}, got ${typeName(v)}`); return }
    if (s.enum && !s.enum.some((option) => equal(option, v))) errors.push(`${path}: must be one of ${JSON.stringify(s.enum)}`)
    const unfit = formats ? formatProblem({ format: s.format, required }, v) : undefined
    if (unfit) errors.push(`${path}: ${unfit}`)
    if (Array.isArray(v)) {
      if (s.items) v.forEach((item, i) => check(s.items!, item, `${path}[${i}]`, depth + 1, false))
      return
    }
    if (!isObject(v)) return
    for (const key of s.required ?? []) if (!Object.hasOwn(v, key)) errors.push(`${path}.${key}: is required`)
    for (const [key, child] of Object.entries(s.properties ?? {})) if (Object.hasOwn(v, key)) check(child, v[key]!, `${path}.${key}`, depth + 1, !!s.required?.includes(key))
  }
  check(schema, value, "output", 0, true)
  return errors
}

export const matchesType = (type: InputSpec["type"], value: Json): boolean =>
  type === "json" || (type === "table" ? Array.isArray(value) : type === "number" ? typeof value === "number" && Number.isFinite(value) : typeof value === type)

function coerce(type: InputSpec["type"], value: Json): Json | undefined {
  if (typeof value === "string") {
    if (type === "number") return value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : undefined
    if (type === "boolean") return value === "true" ? true : value === "false" ? false : undefined
    if (type === "json") {
      try { return JSON.parse(value) as Json } catch { return undefined }
    }
  }
  return matchesType(type, value) ? value : undefined
}

export function checkInputs(def: Pick<FlowDef, "inputs">, raw: Record<string, Json>): { inputs: Record<string, Json>; problems: Problem[] } {
  const inputs: [string, Json][] = []
  const problems: Problem[] = []
  const fail = (name: string, message: string) => problems.push({ path: `inputs.${name}`, message, severity: "error" })
  for (const name of Object.keys(raw)) if (!Object.hasOwn(def.inputs, name)) fail(name, `unknown input${didYouMean(name, Object.keys(def.inputs))}`)
  for (const [name, spec] of Object.entries(def.inputs)) {
    let value = Object.hasOwn(raw, name) ? raw[name] : undefined
    // What an empty box or a template that found nothing gives, where "" could only be refused.
    const blank = value === "" && !spec.required && (spec.type === "number" || spec.kind !== undefined || spec.format === "date" || spec.format === "datetime")
    if (value === undefined || value === null || blank) {
      if (spec.default !== undefined) inputs.push([name, structuredClone(spec.default)])
      else if (spec.required) fail(name, "is required")
      continue
    }
    const coerced = coerce(spec.type, value)
    if (coerced === undefined) { fail(name, `expected ${spec.type}, got ${JSON.stringify(value)}`); continue }
    value = coerced
    const unfit = formatProblem(spec, value) ?? limitProblem(spec, value)
    if (spec.enum && !spec.enum.some((option) => equal(option, value!))) fail(name, `must be one of ${JSON.stringify(spec.enum)}`)
    else if (unfit) fail(name, unfit)
    else inputs.push([name, value])
  }
  return { inputs: Object.fromEntries(inputs), problems }
}
