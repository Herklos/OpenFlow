// A table as text for a spreadsheet: tabs to paste, commas to save. Pure.
import type { Json } from "../../../../src/flow/types.ts"

export type Cell = string | number | null

/** A spreadsheet runs a cell that starts like a formula, so text that does is marked as text. */
const inert = (cell: Cell): string => (typeof cell === "string" && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : String(cell ?? ""))

export const asTabs = (rows: Cell[][]): string => rows.map((row) => row.map((cell) => inert(cell).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n")

export const asCsv = (rows: Cell[][]): string =>
  rows.map((row) => row.map((cell) => { const text = inert(cell); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text }).join(",")).join("\r\n") + "\r\n"

/** A name every system takes, from the words of a title. */
export const fileName = (title: string, ending = "csv"): string => `${title.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80).toLowerCase() || "table"}.${ending}`

/** A value of a result as a cell: a number stays one, a list or an object is written out. */
export const cellOf = (value: Json | undefined): Cell =>
  (value === null || value === undefined ? null : typeof value === "string" || typeof value === "number" ? value : typeof value === "boolean" ? (value ? "Yes" : "No")
    : Array.isArray(value) && value.every((one) => one === null || typeof one !== "object") ? value.map((one) => String(one ?? "")).join(", ") : JSON.stringify(value))

/** Cells copied from a spreadsheet, or the text of a CSV file. The separator is the one the first line uses most. Empty lines go. */
export function readCells(source: string): string[][] {
  const text = source.replace(/^\ufeff/, "")
  const first = text.replace(/"[^"]*"/g, "").split(/\r?\n/, 1)[0] ?? ""
  const separator = ["\t", ";", ","].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1]).find(([, n]) => n > 1)?.[0] ?? "\t"
  const rows: string[][] = [[]]
  let cell = ""
  let quoted = false
  const end = () => { rows.at(-1)!.push(cell); cell = "" }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') cell += text[++i]!
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator) end()
    else if (c === "\n") { end(); rows.push([]) }
    else if (c !== "\r") cell += c
  }
  end()
  return rows.filter((row) => row.some((one) => one.trim()))
}
