// The rows of a CSV text as maps, and what a cell means as a number, a date or a truth value.
import { formatProblem } from "../def/value/look.ts"
import type { Json } from "../types.ts"
import { parseCsv, unguard } from "./csv.ts"
import { FileError } from "./paths.ts"

export const COLUMN_TYPES = ["string", "number", "boolean", "date", "datetime", "json"] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

/** `row` as a spreadsheet numbers it: the header is row 1. */
export type Row = { row: number; cells: Record<string, string> }
export type Table = { columns: string[]; rows: Row[]; delimiter: string }

export function readTable(text: string, options: { delimiter?: string; header?: boolean; names?: string[] } = {}): Table {
  const { rows, delimiter } = parseCsv(text, options.delimiter)
  const header = options.header ?? true
  const columns = header ? (rows[0] ?? []).map((name) => unguard(name.trim())) : options.names ?? []
  if (header && rows.length) {
    const blank = columns.findIndex((name) => !name)
    // A spreadsheet often leaves empty columns at the end; they are nothing only when every cell is empty.
    const empty = blank !== -1 && columns.every((name, i) => i < blank || (!name && rows.every((row) => !row[i])))
    if (blank !== -1 && !empty) throw new FileError("invalid_csv", `column ${blank + 1} has no name in the first row`)
    if (blank !== -1) columns.length = blank
    const twice = columns.find((name, i) => columns.indexOf(name) !== i)
    if (twice !== undefined) throw new FileError("invalid_csv", `the column "${twice}" is named twice in the first row`)
  }
  const first = header ? 1 : 0
  return {
    delimiter,
    columns,
    rows: rows.slice(first).map((cells, i) => {
      const row = i + first + 1
      if (cells.slice(columns.length).some((cell) => cell !== "")) throw new FileError("invalid_csv", `row ${row} has ${cells.length} cells and there are ${columns.length} columns: quote a cell that holds "${delimiter === "\t" ? "a tab" : delimiter}"`)
      return { row, cells: Object.fromEntries(columns.map((name, c) => [name, unguard(cells[c] ?? "")])) }
    }),
  }
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/
/** 1.234,56 or 1234,5: read only in files that do not separate cells with a comma. */
const COMMA_NUMBER = /^[+-]?(\d{1,3}(\.\d{3})+|\d+),\d+$/

/** An empty cell is empty text for a string, and no value for every other type. */
export function convert(type: ColumnType, text: string, delimiter = ","): { value: Json } | { problem: string } {
  if (type === "string") return { value: text }
  const trimmed = text.trim()
  if (!trimmed) return { value: null }
  const not = (what: string) => ({ problem: `"${trimmed.slice(0, 40)}" is not ${what}` })
  if (type === "number") {
    const plain = delimiter !== "," && COMMA_NUMBER.test(trimmed) ? trimmed.replaceAll(".", "").replace(",", ".") : trimmed
    return NUMBER.test(plain) && Number.isFinite(Number(plain)) ? { value: Number(plain) } : not("a number (write it as 1234.50)")
  }
  if (type === "boolean") {
    const word = trimmed.toLowerCase()
    return ["true", "yes", "1"].includes(word) ? { value: true } : ["false", "no", "0"].includes(word) ? { value: false } : not("true or false")
  }
  if (type === "json") {
    try { return { value: JSON.parse(trimmed) as Json } } catch { return not("JSON") }
  }
  return formatProblem({ format: type, required: true }, trimmed) ? not(type === "date" ? "a date (write it as 2026-03-31)" : "a date and time (write it as 2026-03-31T14:30)") : { value: trimmed }
}
