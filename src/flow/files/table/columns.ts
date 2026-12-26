// `columns:` of a CSV file and of a `table` field: names, or a map of name to type, or to what a form shows of it.
import { at, knownKeys, Reader } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import { looks } from "../../def/value/look.ts"
import type { FileColumn, Json } from "../../types.ts"
import { COLUMN_TYPES, type ColumnType } from "../table.ts"

export function columns(reader: Reader, path: string): FileColumn[] | undefined {
  const raw = reader.get("columns")
  if (raw === undefined) return
  const usage = `needs a list of names, or a map of name to type (${COLUMN_TYPES.join(", ")}) or to {type, title, format, unit, enum, required}`
  const pairs: [Json, Json][] = Array.isArray(raw) ? raw.map((name) => [name, "string"]) : isObject(raw) ? Object.entries(raw) : []
  if (!pairs.length) reader.problems.error(path, usage)
  return pairs.flatMap(([name, type], i): FileColumn[] => {
    if (typeof name !== "string" || !name) {
      reader.problems.error(at(path, i), usage)
      return []
    }
    const where = at(path, name)
    if (!isObject(type)) {
      if (!COLUMN_TYPES.includes(type as ColumnType)) reader.problems.error(where, usage)
      return [{ name, type: type as ColumnType }]
    }
    knownKeys(reader.problems, where, type, ["type", "title", "format", "unit", "enum", "required"])
    const own = new Reader(reader.problems, where, type)
    const kind = own.oneOf("type", COLUMN_TYPES) ?? "string"
    const choices = own.strings("enum")
    return [{ name, type: kind, ...looks(own, kind), ...(own.boolean("required") ? { required: true } : {}), ...(choices ? { enum: choices } : {}) }]
  })
}
