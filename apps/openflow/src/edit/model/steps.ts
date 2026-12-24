// What the forms of the newer steps need to know: what writes, what is approved, and how typed text is kept.
import { parse } from "yaml"
import type { FlowDef } from "../../../../../src/flow/types.ts"
import { isRaw, type Plain } from "./doc.ts"

export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const

/** Whether a step changes something outside. A tool writes unless it, or its server, says it only reads. */
export function writes(raw: Record<string, Plain>, toolEffect?: string): boolean {
  if (raw.type === "http") return ["POST", "PUT", "PATCH", "DELETE"].includes(String(raw.method))
  if (raw.type !== "tool") return false
  return String(raw.effect ?? (toolEffect === "read" ? "read" : "write")) === "write"
}

/** True when some path from the start reaches `id` without passing a step that asks a person. */
export function unapproved(def: FlowDef, id: string): boolean {
  const forward = def.edges.filter((e) => !e.loop)
  const human = new Set(def.nodes.filter((n) => n.type === "human").map((n) => n.id))
  const open = new Set(def.nodes.filter((n) => !forward.some((e) => e.to === n.id)).map((n) => n.id))
  for (const at of open) {
    if (human.has(at)) continue
    for (const edge of forward) if (edge.from === at) open.add(edge.to)
  }
  return open.has(id)
}

/** What was typed, as the type an argument or a field asks for. Templates and what does not fit stay text. */
export function typed(text: string, type: string | undefined): Plain | undefined {
  if (text === "") return undefined
  if (text.includes("{{") || type === "string") return text
  if (type === "number" || type === "integer") return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(text) ? Number(text) : text
  if (type === "boolean") return text === "true" ? true : text === "false" ? false : text
  try {
    const value = JSON.parse(text) as Plain
    return value === null || typeof value === "string" || (type && typeof value !== "object") ? text : value
  } catch {
    return text
  }
}

/** A request body: fields written as JSON or YAML are kept as fields, anything else as text. */
export function bodyValue(text: string): Plain | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith("{{")) return text
  try {
    const value = parse(trimmed, { maxAliasCount: 0 }) as Plain
    return isRaw(value) || Array.isArray(value) ? value : text
  } catch {
    return text
  }
}

/** Status codes typed with commas. */
export const codes = (text: string): number[] => text.split(",").map((s) => s.trim()).filter((s) => /^[1-5]\d\d$/.test(s)).map(Number)

export const RECORD_ACTIONS = ["create", "update", "get", "find", "delete", "note"] as const
const USES: Record<string, string[]> = {
  create: ["fields", "body"],
  update: ["record", "fields", "body"],
  get: ["record"],
  find: ["where", "sort", "limit"],
  delete: ["record"],
  note: ["record", "text"],
}
export const uses = (action: string, key: string): boolean => (USES[action] ?? []).includes(key)
/** The keys an action has no use for, to take out when the action changes. */
export const unused = (action: string): string[] => ["record", "fields", "body", "text", "where", "sort", "limit"].filter((key) => !uses(action, key))

/** Functions that expressions know, offered beside the values of earlier steps. */
export const FUNCTIONS = [
  "today()", "now()", "date(x)", "is_date(x)", "add_days(date, n)", "days_between(a, b)", "format_date(date, pattern)",
  "sum(list)", "min(list)", "max(list)", "avg(list)", "round(x)", "abs(x)", "number(x)",
  "pluck(list, key)", "where(list, key, value)", "unique(list)", "sort_by(list, key)", "group_by(list, key)",
  "count(list, key, value)", "difference(a, b)", "lines(list, text)", "money(x, currency)", "or(a, b)", "range(n)", "concat(a, b)", "merge(a, b)", "keys(map)", "values(map)", "slice(list, from, to)",
  "split(text, separator)", "replace(text, from, to)", "trim(text)", "slug(text)",
]
