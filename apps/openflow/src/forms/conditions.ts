// Conditions a person builds from names, and the expression they are written as. What this can not read back stays an
// expression. Pure.
import type { FlowDef, InputSpec, Json, OutputSchema } from "../../../../src/flow/types.ts"
import { choiceText, dateText, plainName } from "../data/format.ts"
import { nodeTitle } from "../model/node-text.ts"
import { parseNumber } from "../model/inputs.ts"

export type Value = { path: string; label: string; group: string; type: "string" | "number" | "boolean" | "date"; choices?: Json[]; unit?: string }
export type Sign = "==" | "!=" | "<" | "<=" | ">" | ">=" | "contains"
export type Condition = { path: string; sign: Sign; value: string }

type Shape = Pick<InputSpec | OutputSchema, "type" | "title" | "format" | "unit" | "enum">

function valueOf(path: string, name: string, group: string, spec: Shape): Value | undefined {
  if (spec.type !== "string" && spec.type !== "number" && spec.type !== "boolean") return
  return { path, group, label: spec.title ?? plainName(name), type: spec.type === "string" && spec.format === "date" ? "date" : spec.type, ...(spec.enum ? { choices: spec.enum } : {}), ...(spec.unit ? { unit: spec.unit } : {}) }
}

/** What is known when `node` asks: the inputs of the run, and what steps before it gave in a declared shape. */
export function valuesAt(def: FlowDef, node: string): Value[] {
  const before = new Set([node])
  for (const id of before) for (const edge of def.edges) if (edge.to === id) before.add(edge.from)
  before.delete(node)
  const out = Object.entries(def.inputs).map(([name, spec]) => valueOf(`inputs.${name}`, name, "What the run was started with", spec))
  for (const one of def.nodes) {
    if (!before.has(one.id) || one.for_each) continue
    const from = `nodes.${one.id}.output`
    if (one.type === "human") {
      out.push({ path: `${from}.choice`, label: "The answer", group: nodeTitle(one), type: "string", choices: one.options.map((o) => o.id) })
      for (const [name, spec] of Object.entries(one.fields)) out.push(valueOf(`${from}.fields.${name}`, name, nodeTitle(one), spec))
      continue
    }
    const schema = "output" in one ? (one.output as OutputSchema | undefined) : undefined
    const base = one.type === "http" ? `${from}.body` : from
    const walk = (at: string, names: string[], shape: OutputSchema, depth: number) => {
      for (const [name, child] of Object.entries(shape.properties ?? {})) {
        if (child.type === "object" && depth < 2) walk(`${at}.${name}`, [...names, child.title ?? plainName(name)], child, depth + 1)
        else {
          const found = valueOf(`${at}.${name}`, name, nodeTitle(one), child)
          out.push(found && names.length ? { ...found, label: `${names.join(", ")}: ${found.label}` } : found)
        }
      }
    }
    if (schema?.type === "object") walk(base, [], schema, 0)
  }
  return out.filter((v): v is Value => Boolean(v))
}

export const SIGN_NAMES: Record<Sign, string> = { "==": "is", "!=": "is not", "<": "is less than", "<=": "is at most", ">": "is more than", ">=": "is at least", contains: "has the words" }
const DATE_NAMES: Partial<Record<Sign, string>> = { "<": "is before", ">": "is after" }
export const signName = (value: Value, sign: Sign): string => (value.type === "date" && DATE_NAMES[sign]) || SIGN_NAMES[sign]

export function signsFor(value: Value): Sign[] {
  if (value.type === "boolean") return ["=="]
  if (value.choices) return ["==", "!="]
  if (value.type === "number") return ["<", "<=", ">", ">=", "==", "!="]
  if (value.type === "date") return ["<", ">", "=="]
  return ["contains", "==", "!="]
}

export const newCondition = (value: Value): Condition => ({ path: value.path, sign: signsFor(value)[0]!, value: value.type === "boolean" ? "true" : value.choices ? String(value.choices[0] ?? "") : "" })

const quoted = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`

/** The expression, or why it can not be written yet. A value that is not there meets no condition, "is not" included. */
export function writeConditions(conditions: Condition[], values: Value[]): { when: string } | { problem: string; at: number } {
  const parts: string[] = []
  for (const [at, { path, sign, value }] of conditions.entries()) {
    const spec = values.find((v) => v.path === path)
    if (!spec) return { problem: "Choose a value", at }
    if (!value.trim()) return { problem: "Say what to compare with", at }
    const number = spec.type === "number" ? parseNumber(value) : undefined
    if (spec.type === "number" && number === undefined) return { problem: "Enter a number such as 1250 or 12.5", at }
    const other = spec.type === "number" ? String(number) : spec.type === "boolean" ? value : quoted(value.trim())
    if (sign === "contains") parts.push(`contains(lower(${path}), ${quoted(value.trim().toLowerCase())})`)
    else {
      if (sign === "!=") parts.push(`${path} != null`)
      parts.push(`${path} ${sign} ${other}`)
    }
  }
  return { when: [...new Set(parts)].join(" && ") }
}

const PATH = "(?:inputs|nodes)(?:\\.[A-Za-z_][A-Za-z0-9_-]*)+"
const TEXT = "'((?:[^'\\\\]|\\\\.)*)'"
const COMPARE = new RegExp(`^(${PATH}) (==|!=|<=|>=|<|>) (?:${TEXT}|(-?\\d+(?:\\.\\d+)?|true|false|null))$`)
const CONTAINS = new RegExp(`^contains\\(lower\\((${PATH})\\), ${TEXT}\\)$`)
const plain = (text: string): string => text.replace(/\\(.)/g, "$1")

/** "Amount is less than 50 EUR and Known supplier is Yes", or nothing for what only the expression says. */
export function sayConditions(when: string, values: Value[]): string | undefined {
  const read = readConditions(when, values)
  if (!read?.length) return
  return read.map((c) => {
    const value = values.find((v) => v.path === c.path)!
    const other = value.type === "boolean" ? (c.value === "true" ? "yes" : "no") : value.choices ? choiceText(c.value) : value.type === "date" ? dateText(c.value, "date") ?? c.value : value.type === "string" ? `“${c.value}”` : c.value
    return `${value.label} ${signName(value, c.sign)} ${other}${value.unit ? ` ${value.unit}` : ""}`
  }).join(" and ")
}

/** The conditions an expression stands for, or nothing when it says more than they can. */
export function readConditions(when: string, values: Value[]): Condition[] | undefined {
  if (!when.trim()) return []
  const out: Condition[] = []
  // Quoted text may hold `&&` too.
  for (const part of when.match(/(?:'(?:[^'\\]|\\.)*'|[^'&]|(?<!&)&(?!&))+/g) ?? []) {
    const has = CONTAINS.exec(part.trim())
    const compare = COMPARE.exec(part.trim())
    if (has) out.push({ path: has[1]!, sign: "contains", value: plain(has[2]!) })
    else if (compare?.[4] === "null" && compare[2] === "!=") continue
    else if (compare && compare[4] !== "null") out.push({ path: compare[1]!, sign: compare[2] as Sign, value: compare[3] === undefined ? compare[4]! : plain(compare[3]) })
    else return
  }
  const written = out.every((c) => { const v = values.find((one) => one.path === c.path); return v && signsFor(v).includes(c.sign) }) ? writeConditions(out, values) : undefined
  // Read back only when nothing is lost, such as an `!= null` that stands alone.
  const same = (text: string) => text.replace(/\s+/g, " ").trim()
  if (!written || !("when" in written)) return
  const bare = same(when).split(" && ").filter((p) => !p.endsWith("!= null")).join(" && ")
  return bare === same(written.when).split(" && ").filter((p) => !p.endsWith("!= null")).join(" && ") ? out : undefined
}
