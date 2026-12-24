// `{title, value}` of table columns and board cards: an expression with a look.
import type { Json, ValueColumn } from "../../types.ts"
import { at, knownKeys, type Problems, Reader } from "../check.ts"
import { looks } from "../value/look.ts"

export function valueColumns(problems: Problems, path: string, entries: [string, Record<string, Json>][], expression: (path: string, text: string) => void): ValueColumn[] {
  return entries.flatMap(([where, item]) => {
    knownKeys(problems, where, item, ["title", "value", "format", "unit"])
    const reader = new Reader(problems, where, item)
    const look = looks(reader)
    const value = reader.string("value")
    if (look.title === undefined) problems.error(at(where, "title"), "is required")
    if (value === undefined) problems.error(at(where, "value"), "is required")
    else expression(at(where, "value"), value)
    return look.title === undefined || value === undefined ? [] : [{ ...look, title: look.title, value }]
  })
}
