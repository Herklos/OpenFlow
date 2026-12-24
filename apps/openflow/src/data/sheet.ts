// A table as text for a spreadsheet: tabs to paste, commas to save. Pure.
export type Cell = string | number | null

/** A spreadsheet runs a cell that starts like a formula, so text that does is marked as text. */
const inert = (cell: Cell): string => (typeof cell === "string" && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : String(cell ?? ""))

export const asTabs = (rows: Cell[][]): string => rows.map((row) => row.map((cell) => inert(cell).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n")

export const asCsv = (rows: Cell[][]): string =>
  rows.map((row) => row.map((cell) => { const text = inert(cell); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text }).join(",")).join("\r\n") + "\r\n"
