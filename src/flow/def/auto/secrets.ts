// `secrets:` of config.yaml: a name, and the environment variable that holds the value.
import type { Json } from "../../types.ts"
import { at, knownKeys, type Problems, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"

export function secretEntries(problems: Problems, raw: Record<string, Json> | undefined): Record<string, { env: string }> | undefined {
  if (raw === undefined) return
  return Object.fromEntries(Object.entries(raw).flatMap(([name, value]) => {
    const path = at("secrets", name)
    if (!isObject(value) || typeof value.env !== "string" || !value.env) {
      problems.error(path, "must be a map such as {env: HELPDESK_TOKEN}")
      return []
    }
    knownKeys(problems, path, value, ["env"])
    return [[name, { env: new Reader(problems, path, value).string("env")! }]]
  }))
}
