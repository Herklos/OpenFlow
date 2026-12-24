import { readFileSync, realpathSync, statSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { parseDocument } from "yaml"
import type { Json, Problem } from "../types.ts"
import { isObject } from "./expr-eval.ts"

export const ID = /^[a-z][a-z0-9_-]*$/

export class Problems {
  list: Problem[] = []
  error(path: string, message: string): void {
    this.list.push({ path, message, severity: "error" })
  }
  warn(path: string, message: string): void {
    this.list.push({ path, message, severity: "warning" })
  }
  get failed(): boolean {
    return this.list.some((problem) => problem.severity === "error")
  }
}

export const at = (path: string, key: string | number): string => (path ? `${path}.${key}` : String(key))

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]!
}

export function knownKeys(problems: Problems, path: string, value: Record<string, Json>, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue
    const [best] = allowed.map((name) => ({ name, d: distance(key.slice(0, 40), name) })).sort((a, b) => a.d - b.d)
    const hint = best && best.d <= Math.max(2, Math.floor(key.length / 3)) ? `, did you mean "${best.name}"?` : ""
    problems.error(at(path, key), `unknown key "${key}"${hint}`)
  }
}

/** Typed readers: a missing key is `undefined`; a wrong type is reported and read as missing. */
export class Reader {
  problems: Problems
  path: string
  value: Record<string, Json>
  constructor(problems: Problems, path: string, value: Record<string, Json>) {
    this.problems = problems
    this.path = path
    this.value = value
  }
  get(key: string): Json | undefined {
    const value = Object.hasOwn(this.value, key) ? this.value[key] : undefined
    return value === null ? undefined : value
  }
  private typed<T>(key: string, what: string, ok: (value: Json) => boolean): T | undefined {
    const value = this.get(key)
    if (value === undefined) return undefined
    if (ok(value)) return value as T
    this.problems.error(at(this.path, key), `must be ${what}`)
    return undefined
  }
  string(key: string): string | undefined {
    return this.typed(key, "a string", (v) => typeof v === "string")
  }
  boolean(key: string): boolean | undefined {
    return this.typed(key, "true or false", (v) => typeof v === "boolean")
  }
  int(key: string, min: number): number | undefined {
    return this.typed(key, `a whole number of at least ${min}`, (v) => Number.isSafeInteger(v) && (v as number) >= min)
  }
  object(key: string): Record<string, Json> | undefined {
    return this.typed(key, "a map", isObject)
  }
  strings(key: string): string[] | undefined {
    return this.typed(key, "a list of strings", (v) => Array.isArray(v) && v.every((item) => typeof item === "string"))
  }
  oneOf<T extends string>(key: string, options: readonly T[]): T | undefined {
    return this.typed(key, `one of ${options.join(", ")}`, (v) => options.includes(v as T))
  }
  env(key: string): Record<string, string> {
    const map = this.object(key) ?? {}
    return Object.fromEntries(Object.entries(map).flatMap(([name, value]) => {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [[name, String(value)]]
      this.problems.error(at(at(this.path, key), name), "must be a string")
      return []
    }))
  }
}

const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

/** Reads `<key>` (a duration such as `30s`) or `<key>_ms` (a number). */
export function duration(reader: Reader, key: string): number | undefined {
  const long = `${key}_ms`
  const text = reader.get(key)
  const ms = reader.int(long, 0)
  if (text === undefined) return ms
  if (reader.get(long) !== undefined) reader.problems.error(at(reader.path, key), `give "${key}" or "${long}", not both`)
  const match = typeof text === "string" ? /^(\d+)(ms|s|m|h|d)$/.exec(text.trim()) : null
  const result = match ? Number(match[1]) * UNITS[match[2]!]! : NaN
  if (Number.isSafeInteger(result)) return result
  reader.problems.error(at(reader.path, key), 'must be a duration such as "500ms", "30s", "5m", "2h" or "1d"')
  return ms
}

/** A finite, acyclic, bounded JSON value: YAML can express more than that. */
function isJson(value: unknown, depth: number, budget: { left: number }): boolean {
  if (depth > 60 || --budget.left < 0) return false
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isJson(item, depth + 1, budget))
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false
  return Object.values(value).every((item) => isJson(item, depth + 1, budget))
}

/** Parses YAML into a map; `undefined` after reporting why not. An empty document is an empty map. */
export function readYaml(problems: Problems, source: string): Record<string, Json> | undefined {
  try {
    if (source.length > 1024 * 1024) throw new Error("the file is larger than 1 MB")
    const document = parseDocument(source, { uniqueKeys: true })
    if (document.errors.length) {
      for (const error of document.errors) problems.error("", `YAML: ${error.message.split("\n")[0]!.replace(/:$/, "")}`)
      return undefined
    }
    const value: unknown = document.toJS({ maxAliasCount: 50 }) ?? {}
    if (!isJson(value, 0, { left: 50_000 })) throw new Error("the document holds values that are not plain data, or is too large or deeply nested")
    if (isObject(value)) return value
    problems.error("", "the document must be a map")
  } catch (error) {
    problems.error("", `YAML: ${(error as Error).message}`)
  }
  return undefined
}

const MAX_BYTES = 1024 * 1024

const inside = (base: string, path: string): boolean => {
  const rel = relative(base, path)
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** Resolves `name` under `.flows/<dir>`, refusing anything that leaves it, symlinks included. */
export function resolveFlowFile(root: string, dir: string, name: string): { path: string } | { error: string } {
  const lexical = resolve(root, ".flows", dir)
  const target = resolve(lexical, name)
  if (isAbsolute(name) || name.includes("\0") || !inside(lexical, target)) return { error: `"${name}" must be a path inside .flows/${dir}/` }
  try {
    const real = realpathSync(target)
    if (!inside(join(realpathSync(root), ".flows", dir), real)) return { error: `"${name}" leads outside .flows/${dir}/` }
    const stats = statSync(real)
    if (!stats.isFile()) return { error: `"${name}" is not a file` }
    if (stats.size > MAX_BYTES) return { error: `"${name}" is larger than 1 MB` }
    return { path: real }
  } catch {
    return { error: `.flows/${dir}/${name} does not exist` }
  }
}

export function readFlowFile(root: string, dir: string, name: string): { text: string } | { error: string } {
  const found = resolveFlowFile(root, dir, name)
  if ("error" in found) return found
  try {
    return { text: readFileSync(found.path, "utf8") }
  } catch (error) {
    return { error: `cannot read "${name}": ${(error as Error).message}` }
  }
}
