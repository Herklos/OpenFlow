// A table a person corrects in a form: a control in each cell, and cells of a spreadsheet pasted anywhere in it.
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react"
import type { InputSpec } from "../../../../src/flow/types.ts"
import { valueText } from "../data/format.ts"
import { enumOptions } from "../model/inputs.ts"
import { asRaw, coerceTable, columnsOf, columnTitle, newRow, pasteInto, rowsOf, totals, type TableRow } from "./rows.ts"
import { Button } from "../ui/button"
import { Part, useFieldProps } from "../ui/field"
import { Select, type SelectOption } from "../ui/select"

/** Rows drawn before the person asks for the rest. */
const PAGE = 100

/** A word that is not in the list stays in sight, to be corrected. */
function offered(spec: InputSpec, text: string): SelectOption[] {
  const options = enumOptions(spec)
  return !text || options.some((o) => o.value === text) ? options : [...options, { value: text, label: `${text.replace(/^"|"$/g, "")} (not in the list)` }]
}

function Cell({ spec, label, value, wrong, onChange }: { spec: InputSpec; label: string; value: string | boolean | undefined; wrong?: string; onChange: (next: string | boolean) => void }) {
  const text = typeof value === "string" ? value : ""
  const said = wrong ? `${label}. ${wrong}` : label
  if (spec.enum) return <Select label={said} value={text} options={offered(spec, text)} onChange={onChange} />
  if (spec.type === "boolean") return <label className="flag"><input type="checkbox" aria-label={said} checked={value === true} onChange={(e) => onChange(e.target.checked)} /></label>
  const date = spec.format === "date" && (!text || /^\d{4}-\d{2}-\d{2}$/.test(text))
  return <input className="of-input" aria-label={said} aria-invalid={wrong ? true : undefined} type={date ? "date" : "text"} inputMode={spec.type === "number" ? "decimal" : undefined} value={text} onChange={(e) => onChange(e.target.value)} />
}

export function TableInput({ spec, raw, label, onChange }: { spec: InputSpec; raw: string | boolean | undefined; label: string; onChange: (raw: string) => void }) {
  const field = useFieldProps()
  const failed = field["aria-invalid"] === true
  const box = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const focus = useRef<{ row: number; column: number } | null>(null)
  // Told on sending, and from then on as it is typed.
  const [told, setTold] = useState(false)
  const [all, setAll] = useState(false)
  useEffect(() => { if (failed) setTold(true) }, [failed])
  const columns = columnsOf(spec)
  const rows = rowsOf(raw)
  const errors = told || failed ? coerceTable(spec, raw).errors : {}
  const last = Math.max(-1, ...Object.keys(errors).map(Number))
  const shown = all ? rows : rows.slice(0, Math.max(PAGE, last + 1))
  const sums = totals(spec, rows)
  const put = (next: TableRow[]) => onChange(asRaw(next))
  const cellAt = (row: number, column: number) => box.current?.querySelector<HTMLElement>(`[data-cell="${row}.${column}"] :is(input, select)`)
  useEffect(() => {
    if (!focus.current) return
    const { row, column } = focus.current
    ;(cellAt(row, column) ?? box.current?.querySelector<HTMLElement>("button"))?.focus()
    focus.current = null
  })
  const add = () => { focus.current = { row: rows.length, column: 0 }; setAll(true); put([...rows, newRow(spec)]) }
  const keys = (e: KeyboardEvent, row: number, column: number) => {
    // Up and down belong to a list and to a date.
    const own = e.target instanceof HTMLSelectElement || (e.target as HTMLInputElement).type === "date"
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (row === rows.length - 1) { focus.current = { row: row + 1, column }; setAll(true); put([...rows, newRow(spec)]) } else cellAt(row + 1, column)?.focus()
    } else if (!own && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault()
      cellAt(row + (e.key === "ArrowDown" ? 1 : -1), column)?.focus()
    }
  }
  const paste = (e: ClipboardEvent, row: number, column: number) => {
    const next = pasteInto(spec, rows, { row, column }, e.clipboardData.getData("text/plain"))
    if (!next) return
    e.preventDefault()
    put(next)
  }
  const open = async (chosen: File | undefined) => {
    if (!chosen) return
    const filled = rows.filter((row) => Object.values(row).some((v) => v !== "" && v !== false))
    put(pasteInto(spec, filled, { row: filled.length, column: 0 }, await chosen.text(), true) ?? rows)
  }
  return (
    <div className="of-rows" ref={box}>
      {rows.length ? (
        <div className="of-data" role="region" aria-label={label}>
          <table aria-label={label}>
            <thead><tr>{columns.map(([name, column]) => <th key={name} scope="col" className={column.type === "number" ? "num" : undefined}><span>{columnTitle(name, column)}{column.unit ? <small> {column.unit}</small> : null}</span></th>)}<th aria-label="Remove a row" /></tr></thead>
            <tbody>
              {shown.map((row, r) => (
                <tr key={r}>
                  {columns.map(([name, column], c) => {
                    const wrong = errors[r]?.[name]
                    const title = columnTitle(name, column)
                    return (
                      <td key={name} data-wrong={wrong ? true : undefined} data-cell={`${r}.${c}`} data-title={title} className={column.type === "number" ? "num" : column.type === "string" && !column.format && !column.enum ? "text" : undefined} onKeyDown={(e) => keys(e, r, c)} onPaste={(e) => paste(e, r, c)}>
                        <Part invalid={Boolean(wrong)}><Cell spec={column} label={`${title}, row ${r + 1}`} value={row[name]} wrong={wrong} onChange={(next) => put(rows.map((one, i) => (i === r ? { ...one, [name]: next } : one)))} /></Part>
                        {wrong ? <span className="error">{wrong}</span> : null}
                      </td>
                    )
                  })}
                  <td className="end"><Button kind="quiet" small label={`Remove row ${r + 1}`} onPress={() => { focus.current = { row: Math.min(r, rows.length - 2), column: 0 }; put(rows.filter((_, i) => i !== r)) }}><svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></Button></td>
                </tr>
              ))}
            </tbody>
            {Object.keys(sums).length ? <tfoot><tr>{columns.map(([name, column], c) => <td key={name} data-title={columnTitle(name, column)} className={column.type === "number" ? "num" : undefined}>{name in sums ? valueText(sums[name], column) : c === 0 ? "Total" : null}</td>)}<td /></tr></tfoot> : null}
          </table>
        </div>
      ) : <p className="of-note">No rows.</p>}
      {shown.length < rows.length ? <Button small onPress={() => setAll(true)}>Show all {rows.length} rows</Button> : null}
      <div className="of-actions">
        <Button small onPress={add}>Add a row</Button>
        <Button small onPress={() => file.current?.click()}>Add rows from a CSV file</Button>
        <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" hidden aria-label={`CSV file for ${label}`} onChange={(e) => { void open(e.target.files?.[0]); e.target.value = "" }} />
        {rows.length ? <span className="hint">Cells copied from a spreadsheet can be pasted into any cell.</span> : null}
      </div>
    </div>
  )
}
