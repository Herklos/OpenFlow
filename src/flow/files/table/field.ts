// The `table` field of a question: rows a person can correct, checked like a CSV read and edited as CSV.
import { isObject } from "../../def/expr-eval.ts"
import type { FileColumn, InputSpec, Json } from "../../types.ts"
import { csvLine } from "../csv.ts"
import { convert, readTable } from "../table.ts"

export const MAX_ROWS = 10_000

type Checked = { rows: Json[] } | { problem: string }

/** A list of maps with every column. `extra`: keys beside the columns are dropped, as a step's own rows may hold more. */
export function checkTable(columns: FileColumn[], value: Json, extra = false): Checked {
  if (!Array.isArray(value)) return { problem: "must be a list of rows" }
  if (value.length > MAX_ROWS) return { problem: `has more than ${MAX_ROWS} rows` }
  const rows: Json[] = []
  for (const [i, row] of value.entries()) {
    const at = `row ${i + 1}`
    if (!isObject(row)) return { problem: `${at} is not a map of column to value` }
    const names = columns.map((c) => c.name)
    const unknown = extra ? undefined : Object.keys(row).find((key) => !names.includes(key))
    if (unknown !== undefined) return { problem: `${at} has no column "${unknown}": the columns are ${names.join(", ")}` }
    const out: Record<string, Json> = {}
    for (const { name, type, required, enum: choices } of columns) {
      const cell = row[name] ?? null
      const read = typeof cell === "string" ? convert(type, cell)
        : cell === null ? { value: type === "string" ? "" : null }
          : type === "json" || typeof cell === type ? { value: cell }
            : type === "string" && (typeof cell === "number" || typeof cell === "boolean") ? { value: String(cell) }
              : { problem: `${JSON.stringify(cell).slice(0, 40)} is not a ${type}` }
      if ("problem" in read) return { problem: `${at}, column "${name}": ${read.problem}` }
      const empty = read.value === null || read.value === ""
      if (empty && required) return { problem: `${at}, column "${name}": needs a value` }
      if (!empty && choices && !choices.includes(String(read.value))) return { problem: `${at}, column "${name}": must be one of ${choices.join(", ")}` }
      out[name] = read.value
    }
    rows.push(out)
  }
  return { rows }
}

/** As a spreadsheet writes it, `;` and decimal commas included. Throws with what is wrong. */
export function tableFromCsv(columns: FileColumn[], text: string): Json[] {
  if (!text.trim()) return []
  const table = readTable(text)
  const names = columns.map((c) => c.name)
  const unknown = table.columns.find((name) => !names.includes(name))
  if (unknown !== undefined) throw new Error(`there is no column "${unknown}": the columns are ${names.join(", ")}`)
  return table.rows.map(({ row, cells }) => Object.fromEntries(columns.map(({ name, type }) => {
    const read = convert(type, cells[name] ?? "", table.delimiter)
    if ("problem" in read) throw new Error(`row ${row}, column "${name}": ${read.problem}`)
    return [name, read.value]
  })))
}

export function tableToCsv(columns: FileColumn[], value: Json | undefined): string {
  const rows = Array.isArray(value) ? value.filter(isObject) : []
  return [columns.map((c) => c.name), ...rows.map((row) => columns.map((c) => row[c.name] ?? null))].map((cells) => `${csvLine(cells, ",")}\n`).join("")
}

/** The rows as they are listed for a person, the first twenty. */
export function tableLines(columns: FileColumn[], value: Json | undefined): string[] {
  const lines = tableToCsv(columns, value).trimEnd().split("\n")
  return lines.length > 21 ? [...lines.slice(0, 21), `and ${lines.length - 21} more rows`] : lines
}

/** A value typed on the command line for this field: JSON, or the CSV text of a file. */
export const tableOf = (spec: InputSpec, text: string): Json => (text.trimStart().startsWith("[") ? JSON.parse(text) as Json : tableFromCsv(spec.columns!, text))
