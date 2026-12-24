import type { Json } from "../types.ts"
import { parseExpression } from "./expr-parse.ts"
import type { Expr } from "./expr-parse.ts"
import { ExprError } from "./expr-tokens.ts"
import { applyFunction } from "./functions/index.ts"

const MAX_STRING = 4 * 1024 * 1024

export const isObject = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value)

export const truthy = (value: Json): boolean => Boolean(value)

export function format(value: Json): string {
  if (value === null) return ""
  return typeof value === "object" ? JSON.stringify(value) : String(value)
}

export function equal(a: Json, b: Json, depth = 0): boolean {
  if (a === b) return true
  if (depth > 100) return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => equal(item, b[i]!, depth + 1))
  if (!isObject(a) || !isObject(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && equal(a[key]!, b[key]!, depth + 1))
}

/** Own data only: nothing inherited is ever readable. */
export function member(object: Json, key: Json): Json {
  if (typeof key !== "string" && typeof key !== "number") return null
  if (Array.isArray(object) || typeof object === "string") {
    if (key === "length") return object.length
    const index = typeof key === "number" ? key : /^(0|[1-9]\d*)$/.test(key) ? Number(key) : -1
    return Number.isInteger(index) && index >= 0 && index < object.length ? object[index] ?? null : null
  }
  if (!isObject(object) || !Object.hasOwn(object, key)) return null
  const value = (object as Record<string, unknown>)[key]
  return value === undefined || typeof value === "function" ? null : (value as Json)
}

const bounded = (text: string): string => {
  if (text.length > MAX_STRING) throw new ExprError("expression result is too large")
  return text
}

const has = (container: Json, value: Json): boolean => {
  if (Array.isArray(container)) return container.some((item) => equal(item, value))
  if (typeof container === "string") return value !== null && container.includes(format(value))
  return isObject(container) && typeof value === "string" && Object.hasOwn(container, value)
}

function binary(op: string, a: Json, b: Json): Json {
  if (op === "==") return equal(a, b)
  if (op === "!=") return !equal(a, b)
  if (op === "in") return has(b, a)
  if (op === "<" || op === "<=" || op === ">" || op === ">=") {
    const comparable = (typeof a === "number" && typeof b === "number") || (typeof a === "string" && typeof b === "string")
    if (!comparable) return false
    const x = a as number
    const y = b as number
    return op === "<" ? x < y : op === "<=" ? x <= y : op === ">" ? x > y : x >= y
  }
  if (op === "+" && (typeof a === "string" || typeof b === "string")) return bounded(format(a) + format(b))
  if (typeof a !== "number" || typeof b !== "number") return null
  const result = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : a % b
  return Number.isFinite(result) ? result : null
}

const text = (value: Json): string => format(value)

function call(fn: string, args: Expr[], scope: Record<string, unknown>): Json {
  const arg = (i: number): Json => (args[i] ? run(args[i]!, scope) : null)
  if (fn === "raw") return arg(0)
  if (fn === "default") return arg(0) ?? arg(1)
  const x = arg(0)
  switch (fn) {
    case "len": return typeof x === "string" || Array.isArray(x) ? x.length : isObject(x) ? Object.keys(x).length : 0
    case "contains": return has(x, arg(1))
    case "starts_with": return typeof x === "string" && x.startsWith(text(arg(1)))
    case "ends_with": return typeof x === "string" && x.endsWith(text(arg(1)))
    case "lower": return text(x).toLowerCase()
    case "upper": return text(x).toUpperCase()
    case "trim": return text(x).trim()
    case "split": return x === null ? [] : text(x).split(text(arg(1)))
    case "join": {
      if (!Array.isArray(x)) return text(x)
      const separator = args.length > 1 ? text(arg(1)) : ","
      let out = ""
      x.forEach((item, i) => { out = bounded(out + (i ? separator : "") + text(item)) })
      return out
    }
    case "json": return bounded(JSON.stringify(x))
    case "parse_json": {
      if (typeof x !== "string") return null
      try { return JSON.parse(x) as Json } catch { return null }
    }
    case "keys": return isObject(x) ? Object.keys(x) : []
    case "first": return member(x, 0)
    case "last": return Array.isArray(x) || typeof x === "string" ? member(x, x.length - 1) : null
    case "slice": {
      if (typeof x !== "string" && !Array.isArray(x)) return null
      const start = arg(1)
      const end = arg(2)
      return x.slice(typeof start === "number" ? start : 0, typeof end === "number" ? end : undefined)
    }
  }
  return applyFunction(fn, args.map((_, i) => arg(i)), scope)
}

export function run(node: Expr, scope: Record<string, unknown>): Json {
  switch (node.type) {
    case "lit": return node.value
    case "list": return node.items.map((item) => run(item, scope))
    case "name": return member(scope as Json, node.name)
    case "member": return member(run(node.object, scope), run(node.key, scope))
    case "call": return call(node.fn, node.args, scope)
    case "unary": {
      const value = run(node.arg, scope)
      if (node.op === "!") return !truthy(value)
      return typeof value === "number" ? -value : null
    }
    case "binary": {
      const left = run(node.left, scope)
      if (node.op === "&&") return truthy(left) ? run(node.right, scope) : left
      if (node.op === "||") return truthy(left) ? left : run(node.right, scope)
      return binary(node.op, left, run(node.right, scope))
    }
    case "ternary": return truthy(run(node.test, scope)) ? run(node.yes, scope) : run(node.no, scope)
  }
}

export function evaluate(expression: string, scope: Record<string, unknown>): Json {
  return run(parseExpression(expression), scope)
}
