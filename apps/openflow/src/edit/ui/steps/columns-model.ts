// The columns of a table a person corrects, as a flow writes them.
import { isRaw, type Plain, type Raw } from "../../model/doc.ts"

export type ColumnRow = { name: string; type: string; raw: Plain }

const text = (value: unknown) => (typeof value === "string" ? value : "")

/** Written as names, or as a map of name to type or to settings. What a column says beside its type stays. */
export const columnRows = (value: Plain | undefined): ColumnRow[] =>
  Array.isArray(value)
    ? value.map((name) => ({ name: String(name), type: "string", raw: "string" }))
    : Object.entries(isRaw(value) ? value : {}).map(([name, raw]) => ({ name, type: (isRaw(raw) ? text(raw.type) : text(raw)) || "string", raw }))

export const columnsFrom = (rows: ColumnRow[]): Raw => Object.fromEntries(rows.map(({ name, raw }) => [name, raw]))

export const withType = (row: ColumnRow, type: string): ColumnRow => ({ ...row, type, raw: isRaw(row.raw) ? { ...row.raw, type } : type })

export function freeColumn(rows: ColumnRow[]): string {
  let n = rows.length + 1
  while (rows.some((r) => r.name === `column_${n}`)) n++
  return `column_${n}`
}

/** Why a column can not be called this, or undefined. */
export const badColumn = (rows: ColumnRow[], at: number, name: string): string | undefined =>
  !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) ? "Letters, digits, _ and -, starting with a letter" : rows.some((r, i) => i !== at && r.name === name) ? "Another column has this name" : undefined
