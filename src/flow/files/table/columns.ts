// `columns:` of a CSV file and of a `table` field: names, or a map of name to type.
import { at, type Reader } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { FileColumn, Json } from "../../types.ts"
import { COLUMN_TYPES, type ColumnType } from "../table.ts"

export function columns(reader: Reader, path: string): FileColumn[] | undefined {
  const raw = reader.get("columns")
  if (raw === undefined) return
  const usage = `needs a list of names, or a map of name to type (${COLUMN_TYPES.join(", ")})`
  const pairs: [Json, Json][] = Array.isArray(raw) ? raw.map((name) => [name, "string"]) : isObject(raw) ? Object.entries(raw) : []
  if (!pairs.length) reader.problems.error(path, usage)
  return pairs.flatMap(([name, type], i): FileColumn[] => {
    if (typeof name !== "string" || !name) {
      reader.problems.error(at(path, i), usage)
      return []
    }
    if (!COLUMN_TYPES.includes(type as ColumnType)) reader.problems.error(at(path, name), usage)
    return [{ name, type: type as ColumnType }]
  })
}
