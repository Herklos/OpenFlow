// CSV as spreadsheets write it (RFC 4180, also with `;` or tabs), and the guard against cells that run as formulas.
import { FileError } from "./paths.ts"

export const DELIMITERS = [",", ";", "\t"] as const

/** The one the first line uses most, outside quotes. */
export function sniff(text: string): string {
  const count = new Map<string, number>()
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === "\n" || c === "\r")) break
    else if (!quoted && (DELIMITERS as readonly string[]).includes(c)) count.set(c, (count.get(c) ?? 0) + 1)
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ","
}

export const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)

/** Rows of cells; empty lines are left out. */
export function parseCsv(source: string, delimiter?: string): { rows: string[][]; delimiter: string } {
  const text = stripBom(source)
  const sep = delimiter ?? sniff(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let started = false
  let i = 0
  const endCell = () => { row.push(cell); cell = "" }
  const endRow = () => {
    if (started) { endCell(); rows.push(row) }
    row = []
    cell = ""
    started = false
  }
  while (i < text.length) {
    const c = text[i]!
    if (c === '"' && cell === "") {
      started = true
      let j = i + 1
      for (;; j++) {
        if (j >= text.length) throw new FileError("invalid_csv", `row ${rows.length + 1}: a quote is opened and never closed`)
        if (text[j] !== '"') cell += text[j]
        else if (text[j + 1] === '"') cell += text[j++]
        else break
      }
      i = j + 1
      // Text after the closing quote is kept, as spreadsheets keep it.
      while (i < text.length && text[i] !== sep && text[i] !== "\n" && text[i] !== "\r") cell += text[i++]
      continue
    }
    if (c === sep) {
      started = true
      endCell()
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++
      endRow()
    } else {
      started = true
      cell += c
    }
    i++
  }
  endRow()
  return { rows, delimiter: sep }
}

const FORMULA = /^'*[=+\-@\t\r]/
const PLAIN_NUMBER = /^[+-]?\d+([.,]\d+)?$/

/** A leading `'` keeps a spreadsheet from running a cell; `unguard` takes off exactly the one added. */
export const guard = (text: string) => (FORMULA.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text)
export const unguard = (text: string) => (text.startsWith("'") && FORMULA.test(text.slice(1)) && !PLAIN_NUMBER.test(text.slice(1)) ? text.slice(1) : text)

const cellText = (value: unknown) => (value === null || value === undefined ? "" : typeof value === "string" ? guard(value) : typeof value === "object" ? guard(JSON.stringify(value)) : String(value))

export function csvLine(values: unknown[], delimiter: string): string {
  const cells = values.map((value) => {
    const text = cellText(value)
    return text.includes(delimiter) || /["\r\n]/.test(text) || /^[ \t\ufeff]|[ \t]$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  })
  // One empty cell alone would be an empty line, which is no row.
  return cells.length === 1 && cells[0] === "" ? '""' : cells.join(delimiter)
}
