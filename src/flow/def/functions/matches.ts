// `matches(kind, ...)`. The records are read by what records/kinds.ts puts here: expressions are also parsed in the
// web page, which has no files.
import type { Json } from "../../types.ts"
import { isObject } from "../expr-eval.ts"
import { ExprError } from "../expr-tokens.ts"

type Given = { email?: string; phone?: string; name?: string }
type Matcher = (kind: string, given: Given) => Json

let matcher: Matcher | undefined

export const setMatcher = (next: Matcher): void => {
  matcher = next
}

const KEYS = ["email", "phone", "name"] as const

/** `matches(kind, {email, phone, name})`, or the three one after another. No value is ever said in an error. */
export function matches([kind, first = null, ...rest]: Json[]): Json {
  if (typeof kind !== "string" || !kind) throw new ExprError("matches() needs the name of a kind first, such as matches('contact', inputs.email)")
  const values = isObject(first) && !rest.length ? KEYS.map((key) => first[key] ?? null) : [first, ...rest]
  const given: Given = {}
  for (const [i, value] of values.entries()) {
    if (value === null || value === "") continue
    if (typeof value !== "string") throw new ExprError(`matches() needs text for the ${KEYS[i]}, got ${Array.isArray(value) ? "a list" : typeof value === "object" ? "a map" : `a ${typeof value}`}`)
    given[KEYS[i]!] = value
  }
  if (!matcher) throw new ExprError("matches() works where the records of a project can be read")
  try {
    return matcher(kind, given)
  } catch (error) {
    throw new ExprError(`matches(): ${(error as Error).message}`)
  }
}
