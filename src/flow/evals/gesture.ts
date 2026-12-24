// The two gestures about evaluations, checked the same for the inbox and for the web server.
import type { EvalGesture } from "./types.ts"

/** A file under .flows/prompts/: what it holds is sent to a model, so no path may lead elsewhere. */
export const PROMPT_FILE = /^(?!.*\.\.)[A-Za-z0-9_][A-Za-z0-9_./-]{0,200}$/
export const MODEL_NAME = /^[A-Za-z0-9_]\S{0,200}$/
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const names = (v: unknown, pattern: RegExp) =>
  Array.isArray(v) && v.length > 0 && v.length <= 20 && new Set(v).size === v.length && v.every((s) => typeof s === "string" && pattern.test(s))

const CHECKS: Record<string, [required: boolean, ok: (v: unknown) => boolean]> = {
  name: [true, (v) => typeof v === "string" && NAME.test(v)],
  max_cost_usd: [true, (v) => typeof v === "number" && Number.isFinite(v) && v > 0],
  plan: [true, (v) => typeof v === "string" && /^[0-9a-f]{6,64}$/.test(v)],
  models: [false, (v) => names(v, MODEL_NAME)],
  prompts: [false, (v) => names(v, PROMPT_FILE)],
  repeat: [false, (v) => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 100],
  allow_unpriced: [false, (v) => typeof v === "boolean"],
}

export const isEvalGesture = (type: unknown): type is EvalGesture["type"] => type === "eval" || type === "eval_stop"

/** A clean copy, or what is wrong with it. */
export function readEvalGesture(value: Record<string, unknown>): { gesture: EvalGesture } | { reason: string } {
  const keys = value.type === "eval" ? Object.keys(CHECKS) : ["name"]
  const unknown = Object.keys(value).find((k) => k !== "type" && !keys.includes(k))
  if (unknown !== undefined) return { reason: `${value.type}: unknown key ${JSON.stringify(unknown.slice(0, 50))}` }
  const clean: Record<string, unknown> = { type: value.type }
  for (const key of keys) {
    const [required, ok] = CHECKS[key]!
    const found = value[key]
    if (found === undefined) {
      if (required) return { reason: `${value.type}: ${key} is missing` }
    } else if (!ok(found)) return { reason: `${value.type}: bad ${key}${key === "max_cost_usd" ? ": give a number of dollars above 0" : ""}` }
    else clean[key] = found
  }
  return { gesture: clean as EvalGesture }
}
