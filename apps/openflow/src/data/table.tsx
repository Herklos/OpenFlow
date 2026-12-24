import { useState, type ReactNode } from "react"
import type { Look } from "../../../../src/flow/types.ts"
import { nextSorting, sortRows, type Sorting } from "./sort.ts"
import "../styles/data.css"

type Column = { title: string; look?: Look }
type TableRow = { key: string; cells: ReactNode[]; sort: (string | number | null)[] }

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
export function DataTable({ label, columns, rows }: { label: string; columns: Column[]; rows: TableRow[] }) {
  const [sorting, setSorting] = useState<Sorting>(null)
  const right = columns.map((column, i) => rightAligned(column, rows, i))
  return (
    <div className="of-data" role="region" aria-label={label} tabIndex={0}>
      <table aria-label={label}>
        <thead>
          <tr>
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
          {sortRows(rows, sorting).map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (i === 0
                ? <th key={i} scope="row" className={right[i] ? "num" : undefined}>{cell}</th>
                : <td key={i} className={right[i] ? "num" : undefined}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
