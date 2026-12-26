// A table as text for a spreadsheet: tabs to paste, commas to save. Pure.
import type { Json } from "../../../../src/flow/types.ts"

export type Cell = string | number | null

/** A spreadsheet runs a cell that starts like a formula, so text that does is marked as text. */
const inert = (cell: Cell): string => (typeof cell === "string" && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : String(cell ?? ""))

export const asTabs = (rows: Cell[][]): string => rows.map((row) => row.map((cell) => inert(cell).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n")

export const asCsv = (rows: Cell[][]): string =>
  rows.map((row) => row.map((cell) => { const text = inert(cell); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text }).join(",")).join("\r\n") + "\r\n"

/** A name every system takes, from the words of a title. */
export const fileName = (title: string): string => `${title.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80).toLowerCase() || "table"}.csv`

/** A value of a result as a cell: a number stays one, a list or an object is written out. */
export const cellOf = (value: Json | undefined): Cell =>
  (value === null || value === undefined ? null : typeof value === "string" || typeof value === "number" ? value : typeof value === "boolean" ? (value ? "Yes" : "No")
    : Array.isArray(value) && value.every((one) => one === null || typeof one !== "object") ? value.map((one) => String(one ?? "")).join(", ") : JSON.stringify(value))
