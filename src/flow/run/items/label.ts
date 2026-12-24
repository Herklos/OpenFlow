// How messages name one item of a for_each: its index as `--index` takes it, and what it is.
import { evaluate } from "../../def/index.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { ForEach, Json } from "../../types.ts"
import type { Scope } from "../scope.ts"

const MAX = 40
const NAMES = ["key", "title", "name", "id", "path", "file"]
const scalar = (value: Json | undefined): value is string | number => (typeof value === "string" && value.trim() !== "") || typeof value === "number"

/** The item's `key`, else its value, in short form. Undefined when there is nothing to show. */
export function itemName(each: ForEach, item: Json, index: number, scope: Scope): string | undefined {
  let value: Json = item
  if (each.key !== undefined) {
    try { value = evaluate(each.key, { ...scope, item, index }) } catch { /* the value itself */ }
  }
  if (isObject(value)) value = NAMES.map((name) => (value as Record<string, Json>)[name]).find(scalar) ?? value
  if (value === null || value === undefined) return
  const text = (typeof value === "object" ? JSON.stringify(value) : String(value)).replace(/\s+/g, " ").trim()
  if (text.length <= MAX) return text || undefined
  // The end of a path says which file it is.
  return /^\S*\/\S*$/.test(text) ? `…${text.slice(1 - MAX)}` : `${text.slice(0, MAX - 1)}…`
}

export const itemLabel = (index: number, name?: string): string => (name === undefined || name === String(index) ? `item ${index}` : `item ${index} (${name})`)
