// What would happen to each row of a file. The rows that need a look come first.
import { useState } from "react"
import type { KindDef } from "../../../../../src/flow/types.ts"
import { DataTable } from "../../data/table"
import { StatusMark } from "../../ui/status"
import { Segmented } from "../../ui/segmented"
import { ACTIONS, actionWord, rowText, type ImportAction, type ImportRow } from "../model/import.ts"

const FIRST = 100

export function ImportRows({ kind, rows }: { kind: KindDef; rows: ImportRow[] }) {
  const [only, setOnly] = useState<ImportAction | "all">("all")
  const [all, setAll] = useState(false)
  const there = ACTIONS.filter((action) => rows.some((row) => row.action === action))
  const shown = there.includes(only as ImportAction) ? only : "all"
  const picked = ACTIONS.flatMap((action) => (shown === "all" || shown === action ? rows.filter((row) => row.action === action) : []))
  const cut = all ? picked : picked.slice(0, FIRST)
  if (!rows.length) return null
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      {there.length > 1 ? <Segmented label="Rows to show" value={shown} onChange={setOnly} options={[{ value: "all" as const, label: "All" }, ...there.map((action) => ({ value: action, label: actionWord(action) }))]} /> : null}
      <DataTable
        label="Rows of the file"
        columns={[{ title: "Record" }, { title: "Line" }, { title: "Result" }, { title: "Details" }]}
        rows={cut.map((row) => ({
          key: String(row.line),
          cells: [
            <span>{row.title || `Line ${row.line}`}{row.id ? <span className="of-import-id">{row.id}</span> : null}</span>,
            row.line,
            <span className={`of-import-action ${row.action}`}>{row.action === "refuse" ? <StatusMark status="failed" /> : null}{actionWord(row.action)}</span>,
            <span className="of-import-why">{rowText(kind, row)}</span>,
          ],
          sort: [row.title, row.line, String(ACTIONS.indexOf(row.action)), rowText(kind, row)],
        }))}
      />
      {cut.length < picked.length ? <button type="button" className="of-more" onClick={() => setAll(true)}>Show all {picked.length} rows</button> : null}
    </div>
  )
}
