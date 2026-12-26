// A field whose value is a table: rows a person corrects, adds and removes. The form holds it as JSON text, a cell as
// its control does. Pure.
import type { InputSpec, Json } from "../../../../src/flow/types.ts"
import { choiceText, plainName } from "../data/format.ts"
import { readCells } from "../data/sheet.ts"
import { coerceForm, initialForm, parseNumber, type FormValues } from "../model/inputs.ts"

export type TableRow = FormValues

export const isTable = (spec: InputSpec): boolean => spec.type === "table"
/** A date is text with a format in a form, and a type of its own in a table. */
export const columnsOf = (spec: InputSpec): [string, InputSpec][] => (spec.columns ?? []).map(({ name, type, ...rest }) =>
  [name, type === "date" || type === "datetime" ? { ...rest, type: "string", format: type } : { ...rest, type }])
export const columnTitle = (name: string, spec: InputSpec): string => spec.title ?? plainName(name)

export function rowsOf(raw: string | boolean | undefined): TableRow[] {
  if (typeof raw !== "string" || !raw) return []
  try {
    const found = JSON.parse(raw) as unknown
    return Array.isArray(found) ? (found as TableRow[]) : []
  } catch {
    return []
  }
}
export const asRaw = (rows: TableRow[]): string => JSON.stringify(rows)

const specs = (spec: InputSpec) => Object.fromEntries(columnsOf(spec))

/** The rows a question starts with. What an agent wrote in the wrong shape stays, as text to correct. */
export function startTable(spec: InputSpec): string {
  const rows = Array.isArray(spec.default) ? spec.default : []
  return asRaw(rows.map((row) => {
    const given = typeof row === "object" && row !== null && !Array.isArray(row) ? row : {}
    return initialForm(Object.fromEntries(columnsOf(spec).map(([name, column]) => {
      const value = Object.hasOwn(given, name) && given[name] !== null ? given[name] : undefined
      return [name, value === undefined ? { ...column, default: undefined } : { ...column, default: value }] as [string, InputSpec]
    })))
  }))
}

export const newRow = (spec: InputSpec): TableRow => initialForm(specs(spec))

/** Nothing typed in it: it is not sent. A switch that is off says nothing. */
const isBlankRow = (row: TableRow): boolean => Object.values(row).every((value) => value === false || (typeof value === "string" && !value.trim()))

export type CellErrors = Record<number, Record<string, string>>

/** The value that is sent, and what is wrong by row and column. */
export function coerceTable(spec: InputSpec, raw: string | boolean | undefined): { value: Record<string, Json>[]; errors: CellErrors } {
  const errors: CellErrors = {}
  const value: Record<string, Json>[] = []
  const columns = specs(spec)
  rowsOf(raw).forEach((row, i) => {
    if (isBlankRow(row)) return
    const done = coerceForm(columns, row)
    if (Object.keys(done.errors).length) errors[i] = done.errors
    value.push(done.inputs)
  })
  return { value, errors }
}

export function errorText(spec: InputSpec, errors: CellErrors): string {
  const all = Object.entries(errors).flatMap(([row, cells]) => Object.entries(cells).map(([name, message]) => ({ row: Number(row) + 1, name, message })))
  if (!all.length) return ""
  const { row, name, message } = all[0]!
  const column = specs(spec)[name]
  return `Row ${row}, ${column ? columnTitle(name, column) : name}: ${message}${all.length > 1 ? `, and ${all.length - 1} more to correct` : ""}`
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Pasted text as the control of its column holds it. What fits nothing stays, and is told when the form is sent. */
function cellFrom(spec: InputSpec, text: string): string | boolean {
  const plain = text.trim()
  if (spec.enum) {
    const found = spec.enum.find((one) => same(String(one), plain) || (typeof one === "string" && same(choiceText(one), plain)))
    return found !== undefined ? JSON.stringify(found) : plain && JSON.stringify(plain)
  }
  if (spec.type === "boolean") return /^(yes|true|1|x)$/i.test(plain)
  if (spec.type === "number" && parseNumber(plain) === undefined) {
    // 1.234,50 and 1,234.50 are each one amount: the last sign is the decimal one.
    const amount = plain.replace(/[^\d.,-]/g, "")
    const last = Math.max(amount.lastIndexOf(","), amount.lastIndexOf("."))
    if (amount.includes(",") && amount.includes(".") && last > 0) return `${amount.slice(0, last).replace(/[.,]/g, "")}.${amount.slice(last + 1)}`
    return parseNumber(amount) === undefined ? plain : amount
  }
  return plain
}

/**
 * Cells of a spreadsheet put in from one cell on, over what is there; rows are added as needed. A first row with the
 * names of the columns says which goes where. Nothing for a single line without tabs: that is ordinary typing.
 */
export function pasteInto(spec: InputSpec, rows: TableRow[], at: { row: number; column: number }, text: string, whole = false): TableRow[] | undefined {
  if (!whole && !/[\t\n]/.test(text.trim())) return
  const cells = readCells(text)
  const columns = columnsOf(spec)
  const find = (cell: string) => columns.findIndex(([name, column]) => same(cell, name) || same(cell, columnTitle(name, column)))
  const head = (cells[0] ?? []).map(find)
  const named = head.some((i) => i >= 0) && head.filter((i) => i >= 0).length >= Math.min(2, columns.length)
  const out = rows.map((row) => ({ ...row }))
  cells.slice(named ? 1 : 0).forEach((line, r) => {
    const row = at.row + r
    while (out.length <= row) out.push(newRow(spec))
    line.forEach((cell, c) => {
      const column = columns[named ? head[c]! : at.column + c]
      if (column) out[row]![column[0]] = cellFrom(column[1], cell)
    })
  })
  return out
}

/** Under columns of amounts, their sum: none while one of them can not be read, for it would be wrong. */
export function totals(spec: InputSpec, rows: TableRow[]): Record<string, number> {
  if (rows.length < 2) return {}
  return Object.fromEntries(columnsOf(spec).filter(([, column]) => column.type === "number" && column.format === "money").flatMap(([name]) => {
    const amounts = rows.map((row) => String(row[name] ?? "").trim()).filter(Boolean).map(parseNumber)
    return amounts.length && amounts.every((n) => n !== undefined) ? [[name, Math.round(amounts.reduce((sum, n) => sum! + n!, 0)! * 100) / 100]] : []
  }))
}
