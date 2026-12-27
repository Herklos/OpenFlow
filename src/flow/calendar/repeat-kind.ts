// `repeat:` in a kind file.
import { at, didYouMean, knownKeys, Reader, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { FieldSpec, Json, KindDef } from "../types.ts"
import { RHYTHMS, rhythm } from "./repeat.ts"

const SHAPE = "must name the fields, such as {from: starts, every: every, until: ends}"

export function repeatOfKind(problems: Problems, raw: Json | undefined, def: KindDef): void {
  if (raw === undefined || raw === null) return
  if (!isObject(raw)) return problems.error("repeat", SHAPE)
  knownKeys(problems, "repeat", raw, ["from", "every", "until"])
  const reader = new Reader(problems, "repeat", raw)
  const fields: Record<string, FieldSpec> = def.fields
  const named = (key: "from" | "every" | "until", date: boolean): string | undefined => {
    const name = reader.string(key)
    if (name === undefined) {
      if (key !== "until") problems.error(at("repeat", key), "is required: the name of a field")
      return
    }
    const spec = Object.hasOwn(fields, name) ? fields[name]! : undefined
    const fits = spec?.type === "string" && (!date || spec.format === "date" || spec.format === "datetime")
    if (!fits) problems.error(at("repeat", key), date ? `"${name}" is not a field with format: date or datetime${didYouMean(name, Object.keys(fields))}` : `"${name}" is not a text field of this kind${didYouMean(name, Object.keys(fields))}`)
    return fits ? name : undefined
  }
  const from = named("from", true)
  const every = named("every", false)
  const until = named("until", true)
  if (!from || !every) return
  const spec = fields[every] as { enum?: Json[]; rhythm?: true }
  const wrong = spec.enum?.find((option) => option !== "" && !rhythm(option))
  if (wrong !== undefined) problems.error(at(`fields.${every}`, "enum"), `"${String(wrong)}" is not a rhythm: write ${RHYTHMS}`)
  // Checked where a record is written, so that "monthly" is refused then and not found out later.
  spec.rhythm = true
  def.repeat = { from, every, ...(until ? { until } : {}) }
}
