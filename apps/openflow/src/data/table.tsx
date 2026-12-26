import { useState, type ReactNode } from "react"
import type { Look } from "../../../../src/flow/types.ts"
import { SheetTools } from "../blocks/sheet-tools"
import type { Cell } from "./sheet.ts"
import { nextSorting, sortRows, type Sorting } from "./sort.ts"
import "../styles/data.css"

type Column = { title: string; look?: Look }
type TableRow = { key: string; /** What the box of the row is called. */ name?: string; cells: ReactNode[]; sort: (string | number | null)[] }

/** A column of numbers is set to the right. A date is a number to sort by, not to read as one. */
function rightAligned(column: Column, rows: TableRow[], at: number): boolean {
  const format = column.look?.format
  if (format === "date" || format === "datetime") return false
  if (format === "money" || format === "percent" || format === "duration") return true
  let numbers = false
  for (const row of rows) {
    const value = row.sort[at] ?? null
    if (typeof value === "string") return false
    if (value !== null) numbers = true
  }
  return numbers
}

/** The one table. The first cell of a row is its header. It scrolls in its own frame, on a phone too. */
export function DataTable({ label, columns, rows, foot, sheet, chosen, onChosen }: { /** The cells as a spreadsheet takes them, by the key of a row. With it the table can be copied and saved. */ sheet?: { head: string[]; row: (key: string) => Cell[] }; label: string; columns: Column[]; rows: TableRow[]; /** One cell per column, under the rows. */ foot?: ReactNode[]; /** Keys of the ticked rows. With `onChosen` each row has a box. */ chosen?: string[]; onChosen?: (keys: string[]) => void }) {
  const [sorting, setSorting] = useState<Sorting>(null)
  const right = columns.map((column, i) => rightAligned(column, rows, i))
  const ticked = new Set(chosen)
  const every = rows.length > 0 && rows.every((row) => ticked.has(row.key))
  const sorted = sortRows(rows, sorting)
  return (
    <>
    {sheet && rows.length ? <SheetTools name={label} rows={() => [sheet.head, ...sorted.map((row) => sheet.row(row.key))]} /> : null}
    <div className="of-data" role="region" aria-label={label} tabIndex={0}>
      <table aria-label={label}>
        <thead>
          <tr>
            {onChosen ? <th className="tick"><label><input type="checkbox" aria-label="Select all rows" checked={every} ref={(el) => { if (el) el.indeterminate = !every && ticked.size > 0 }} onChange={() => onChosen(every ? [] : rows.map((row) => row.key))} /></label></th> : null}
            {columns.map((column, i) => {
              const on = sorting?.column === i ? sorting : null
              return (
                <th key={i} scope="col" className={right[i] ? "num" : undefined} aria-sort={on ? (on.down ? "descending" : "ascending") : undefined}>
                  <button type="button" onClick={() => setSorting(nextSorting(sorting, i))}>
                    <span>{column.title}</span>
                    <svg aria-hidden="true" width="8" height="10" viewBox="0 0 8 10" fill="currentColor" className={on ? "on" : undefined}>
                      <path d={on?.down ? "M0 4h8L4 9z" : "M0 6h8L4 1z"} />
                    </svg>
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.key} className={ticked.has(row.key) ? "chosen" : undefined}>
              {onChosen ? <td className="tick"><label><input type="checkbox" aria-label={`Select ${row.name ?? row.key}`} checked={ticked.has(row.key)} onChange={(e) => onChosen(e.target.checked ? [...ticked, row.key] : [...ticked].filter((key) => key !== row.key))} /></label></td> : null}
              {row.cells.map((cell, i) => (i === 0
                ? <th key={i} scope="row" className={right[i] ? "num" : undefined}>{cell}</th>
                : <td key={i} className={right[i] ? "num" : undefined}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
        {foot ? <tfoot><tr>{onChosen ? <td /> : null}{foot.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i} className={right[i] ? "num" : undefined}>{cell}</td>))}</tr></tfoot> : null}
      </table>
    </div>
    </>
  )
}
