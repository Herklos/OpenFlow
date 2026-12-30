// The flow key `one_at_a_time`: a value of the inputs, and what a second run with it does.
import type { FlowDef, Json } from "../../types.ts"
import { at, didYouMean, knownKeys, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"
import type { RefContext } from "../refs.ts"
import { segments } from "../template.ts"
import { checkScoped } from "./triggers.ts"

export function parseOneAtATime(ctx: RefContext, raw: Json | undefined): FlowDef["one_at_a_time"] {
  if (raw === undefined || raw === null) return
  const path = "one_at_a_time"
  const map = isObject(raw) ? raw : { key: raw }
  knownKeys(ctx.problems, path, map, ["key", "else"])
  const reader = new Reader(ctx.problems, path, map)
  const other = reader.oneOf("else", ["wait", "skip"] as const) ?? "wait"
  const key = typeof map.key === "string" ? map.key : ""
  const where = isObject(raw) ? at(path, "key") : path
  if (!key) ctx.problems.error(where, 'needs a value such as "{{ inputs.customer }}"')
  try {
    for (const part of segments(key)) {
      if (!("expr" in part)) continue
      checkScoped(ctx, where, part.expr, "inputs")
      for (const name of part.expr.match(/(?<=\binputs\.)[A-Za-z0-9_-]+/g) ?? []) if (!Object.hasOwn(ctx.inputs, name)) ctx.problems.error(where, `unknown input "${name}"${didYouMean(name, Object.keys(ctx.inputs))}`)
    }
  } catch (e) {
    ctx.problems.error(where, (e as Error).message)
  }
  return { key, else: other }
}
