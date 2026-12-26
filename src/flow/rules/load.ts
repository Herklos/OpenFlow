// .flows/rules.yaml: rules that answer a question of a `human` node.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseDocument } from "yaml"
import { at, knownKeys, locate, Problems, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { Json, Problem } from "../types.ts"
import type { Rule } from "./types.ts"

export const RULES_FILE = ".flows/rules.yaml"

export type { Rule }

export type LoadedRules = { rules: Rule[]; problems: Problem[]; source: string }

const KEYS = ["name", "flow", "node", "when", "choose", "max_per_day", "allow_writes"]

function parse(problems: Problems, source: string): Rule[] {
  const document = parseDocument(source, { uniqueKeys: true })
  if (document.errors.length) {
    for (const error of document.errors) problems.list.push({ path: "", message: `YAML: ${error.message.split("\n")[0]}`, severity: "error", line: error.linePos?.[0].line, column: error.linePos?.[0].col })
    return []
  }
  const raw = document.toJS({ maxAliasCount: 50 }) as Json
  problems.locate = locate(source)
  if (raw === null || raw === undefined) return []
  if (!Array.isArray(raw)) {
    problems.error("", 'must be a list of rules, such as "- { flow: f, node: approve, choose: approve }"')
    return []
  }
  const seen = new Map<string, number>()
  return raw.flatMap((item, i): Rule[] => {
    const path = String(i)
    if (!isObject(item)) {
      problems.error(path, "must be a map")
      return []
    }
    const before = problems.list.filter((p) => p.severity === "error").length
    knownKeys(problems, path, item, KEYS)
    const reader = new Reader(problems, path, item)
    const [flow, node, choose] = ["flow", "node", "choose"].map((key) => {
      if (reader.get(key) === undefined) problems.error(at(path, key), "is required")
      return reader.string(key)
    })
    const when = reader.get("when") === false ? "false" : reader.string("when")
    const name = reader.string("name")
    const max = reader.int("max_per_day", 1)
    const allow = reader.boolean("allow_writes") ?? false
    if (problems.list.filter((p) => p.severity === "error").length > before || !flow || !node || !choose) return []
    const base = name ?? `${flow}/${node}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    if (name !== undefined && n > 1) {
      problems.error(at(path, "name"), `two rules are called "${name}": the daily limit counts by name`)
      return []
    }
    return [{ name: n > 1 ? `${base}#${n}` : base, at: i, flow, node, choose, allow_writes: allow, ...(when === undefined ? {} : { when }), ...(max === undefined ? {} : { max_per_day: max }) }]
  })
}

let last: LoadedRules | undefined

/** The rules of a text that is not saved yet. */
export function parseRules(source: string): LoadedRules {
  const problems = new Problems()
  const rules = parse(problems, source)
  problems.place()
  return { rules, problems: problems.list, source }
}

/** A rule with an error is left out: it answers nothing. */
export function loadRules(root: string): LoadedRules {
  let source = ""
  const problems = new Problems()
  try { source = readFileSync(join(root, RULES_FILE), "utf8") } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") problems.error("", `cannot read ${RULES_FILE}: ${(e as Error).message}`)
    return { rules: [], problems: problems.list, source }
  }
  if (last?.source === source) return last
  const rules = parse(problems, source)
  problems.place()
  return (last = { rules, problems: problems.list, source })
}
