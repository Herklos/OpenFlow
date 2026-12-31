// The keys of `set.save`, `wait` and `human` that are about later: kept values and dates.
import type { HumanNode, Json, SetNode, WaitNode } from "../../types.ts"
import { at, duration, ID, type Reader } from "../check.ts"
import { parseWhen } from "../functions/dates.ts"
import { isTemplated } from "../spec.ts"
import { checkTemplate, type RefContext } from "../refs.ts"

/** `wd` counts working days of `calendar:`, `wh` its working hours. */
export const DURATION = /^(\d+)(ms|s|m|h|d|wd|wh)$/

/** A literal date, or a template giving one. */
function dateText(ctx: RefContext, path: string, value: Json, item: boolean, what: string): string | undefined {
  if (typeof value === "string") {
    if (value.includes("{{")) {
      checkTemplate(ctx, path, value, { item })
      return value
    }
    if (parseWhen(value)) return value
  }
  ctx.problems.error(path, `must be ${what}, such as "2026-01-31" or "{{ add_days(today(), 3) }}"`)
}

export function saved(ctx: RefContext, reader: Reader, values: Record<string, Json>, each: boolean): Pick<SetNode, "save"> {
  const save = reader.strings("save")
  if (save === undefined) return {}
  const path = at(reader.path, "save")
  if (each) ctx.problems.error(path, "cannot be used with for_each: collect the values in a set node after it and save there")
  for (const key of save) {
    if (!ID.test(key)) ctx.problems.error(path, `"${key}" cannot be kept: use [a-z][a-z0-9_-]*`)
    else if (!Object.hasOwn(values, key)) ctx.problems.error(path, `"${key}" is not one of this node's values`)
  }
  return { save }
}

export function waiting(ctx: RefContext, reader: Reader, item: boolean): Pick<WaitNode, "duration_ms" | "until"> {
  const timed = reader.get("duration") !== undefined || reader.get("duration_ms") !== undefined
  const until = reader.get("until")
  if (until === undefined) {
    if (!timed) ctx.problems.error(at(reader.path, "duration"), "is required, or `until` with a date")
    return { duration_ms: duration(reader, "duration") ?? 0 }
  }
  if (timed) ctx.problems.error(at(reader.path, "until"), 'give "duration" or "until", not both')
  return { until: dateText(ctx, at(reader.path, "until"), until, item, "a date or a datetime") ?? "" }
}

function when(ctx: RefContext, reader: Reader, key: "due" | "remind", item: boolean): string | undefined {
  const value = reader.get(key)
  if (value === undefined) return
  if (typeof value === "string" && DURATION.test(value.trim())) return value.trim()
  return dateText(ctx, at(reader.path, key), value, item, 'a duration such as "2d" or "2wd", or a date')
}

export type Timing = Pick<HumanNode, "assignee" | "except" | "due" | "remind" | "on_due">

export function timing(ctx: RefContext, reader: Reader, item: boolean, node: Pick<HumanNode, "options" | "fields">): Timing {
  const result: Timing = {}
  for (const key of ["assignee", "except"] as const) {
    const who = reader.string(key)
    if (who === undefined) continue
    checkTemplate(ctx, at(reader.path, key), who, { item })
    result[key] = who
  }
  const due = when(ctx, reader, "due", item)
  if (due !== undefined) result.due = due
  const remind = when(ctx, reader, "remind", item)
  if (remind !== undefined) result.remind = remind
  const chosen = reader.string("on_due")
  if (chosen === undefined) return result
  const path = at(reader.path, "on_due")
  const options = node.options.map((o) => o.id)
  if (!options.includes(chosen)) ctx.problems.error(path, `no option "${chosen}": choose one of ${options.join(", ")}`)
  if (reader.get("due") === undefined) ctx.problems.error(path, "needs `due`")
  const approvals = node.options.find((o) => o.id === chosen)?.approvals ?? 1
  if (approvals > 1) ctx.problems.error(path, `"${chosen}" needs ${approvals} people, so a date cannot choose it`)
  const needed = Object.entries(node.fields).filter(([, spec]) => spec.required && (spec.default === undefined || isTemplated(spec.default))).map(([name]) => name)
  if (needed.length) ctx.problems.error(path, `nobody fills in the required field "${needed[0]}" when the date passes: give it a default written out`)
  const wanted = node.options.find((o) => o.id === chosen)?.requires ?? []
  const unfilled = wanted.find((name) => {
    const value = node.fields[name]?.default
    return value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length) || isTemplated(value)
  })
  if (unfilled !== undefined) ctx.problems.error(path, `"${chosen}" requires "${unfilled}", which nobody fills in when the date passes: give it a default written out`)
  result.on_due = chosen
  return result
}
