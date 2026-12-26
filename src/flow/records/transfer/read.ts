// An import file as rows of values by record field, whatever the columns are called.
import { didYouMean } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import { stripBom } from "../../files/csv.ts"
import { readTable } from "../../files/table.ts"
import type { Json, KindDef } from "../../types.ts"
import { RecordError } from "../store.ts"
import { MARK } from "./export.ts"

/** `row` as a spreadsheet numbers it (the first row of names is 1); for JSON the place in the list, from 1. */
export type ImportRow = { row: number; values: Record<string, Json> }
/** `delimiter` is there for CSV only: every value is then text, to be read by the field's type. */
export type ImportFile = { columns: { column: string; field: string | null; /** The first value in it. */ sample?: string }[]; rows: ImportRow[]; delimiter?: string }
export type ImportFormat = "csv" | "json"

/** Written by the engine, so they are passed over without a word. */
const BOOKKEEPING = ["kind", "created_at", "updated_at", "updated_by", "hash", "broken", "source", "fields"]
export const ROWS_MAX = 5000

const bad = (message: string) => new RecordError("invalid_import", message)

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

function targets(def: KindDef): { field: string; names: string[] }[] {
  return [
    ...["id", "title", "status", "body"].map((field) => ({ field, names: [field] })),
    ...Object.entries(def.fields).map(([field, spec]) => ({ field, names: [field, ...("title" in spec && spec.title ? [spec.title] : [])] })),
  ]
}

/** Which field each column is: as `map` says, else by the field's name or title. A column that is no field is left out. */
export function mapColumns(def: KindDef, columns: string[], map: Record<string, string>): ImportFile["columns"] {
  const all = targets(def)
  const fields = all.map((t) => t.field)
  for (const [column, field] of Object.entries(map)) {
    if (!columns.includes(column)) throw bad(`--map names the column "${column}", and the file has no such column${didYouMean(column, columns)}: it has ${columns.join(", ")}`)
    if (field && !fields.includes(field)) throw bad(`--map names the field "${field}", and kind "${def.name}" has no such field${didYouMean(field, fields)}`)
  }
  const out = columns.map((column) => {
    if (Object.hasOwn(map, column)) return { column, field: map[column] || null }
    const bare = column.endsWith(MARK) ? column.slice(0, -MARK.length) : column
    const exact = all.find((t) => t.field === bare)
    const close = exact ?? all.find((t) => t.names.some((name) => plain(name) === plain(bare)))
    // A column that was mapped elsewhere keeps its place.
    return { column, field: close && !Object.values(map).includes(close.field) ? close.field : null }
  })
  const twice = out.find((c, i) => c.field && out.findIndex((other) => other.field === c.field) !== i)
  if (twice) throw bad(`two columns are the field "${twice.field}": say which with --map "<column>="`)
  return out
}

function sampleOf(rows: ImportRow[], column: string): { sample?: string } {
  const value = rows.map((row) => (Object.hasOwn(row.values, column) ? row.values[column] : undefined)).find((v) => v !== undefined && v !== null && v !== "")
  return value === undefined ? {} : { sample: (typeof value === "string" ? value : JSON.stringify(value)).slice(0, 100) }
}

function jsonRows(text: string): Record<string, Json>[] {
  let value: unknown
  try { value = JSON.parse(stripBom(text)) } catch (error) { throw bad(`the file is not JSON: ${(error as Error).message}`) }
  const list = isObject(value) && Array.isArray(value.records) ? value.records : value
  if (!Array.isArray(list) || !list.every((item) => isObject(item))) throw bad("a JSON import is a list of maps, one for each record")
  // `records --json` keeps the fields in a map of their own.
  return (list as Record<string, Json>[]).map(({ fields, ...rest }) => ({ ...rest, ...(isObject(fields) ? fields : fields === undefined ? {} : { fields }) }))
}

export function readImport(def: KindDef, text: string, format: ImportFormat, map: Record<string, string> = {}): ImportFile {
  let columns: string[]
  let rows: ImportRow[]
  let delimiter: string | undefined
  if (format === "json") {
    const list = jsonRows(text)
    columns = [...new Set(list.flatMap((item) => Object.keys(item)))]
    rows = list.map((values, i) => ({ row: i + 1, values }))
  } else {
    const table = readTable(text)
    columns = table.columns
    delimiter = table.delimiter
    rows = table.rows.map(({ row, cells }) => ({ row, values: cells }))
  }
  if (rows.length > ROWS_MAX) throw bad(`the file has ${rows.length} rows; import at most ${ROWS_MAX} at a time`)
  const mapped = mapColumns(def, columns, map)
  if (rows.length && !mapped.some((c) => c.field)) throw bad(`no column is a field of kind "${def.name}" (${columns.join(", ")}): use --map "<column>=<field>"`)
  return {
    columns: mapped.filter((c) => c.field || !BOOKKEEPING.includes(c.column)).map((c) => ({ ...c, ...sampleOf(rows, c.column) })),
    rows: rows.map(({ row, values }) => ({ row, values: Object.fromEntries(mapped.flatMap((c) => (c.field && Object.hasOwn(values, c.column) ? [[c.field, values[c.column]!]] : []))) })),
    ...(delimiter === undefined ? {} : { delimiter }),
  }
}
