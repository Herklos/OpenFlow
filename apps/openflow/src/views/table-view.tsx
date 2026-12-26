import { useState } from "react"
import { Link } from "expo-router"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { valueText } from "../data/format.ts"
import { cellOf } from "../data/sheet.ts"
import { DataTable } from "../data/table"
import { Value } from "../data/value"
import { statusLook } from "../model/status.ts"
import { Empty } from "../ui/banner"
import { Input } from "../ui/field"
import { Status } from "../ui/status"
import { runHref } from "./model/screens.ts"

type Table = Extract<ScreenPayload, { type: "table" }>

export function TableView({ screen }: { screen: Table }) {
  const [filter, setFilter] = useState("")
  if (!screen.rows.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No runs yet" body="Each run of these flows is a row here." /></div></div>
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const filtered = screen.rows.length > 10
  const needle = filtered ? filter.trim().toLowerCase() : ""
  const found = !needle ? screen.rows : screen.rows.filter((row) => {
    const words = [row.title, titles[row.flow] ?? row.flow, statusLook(row.status).label, ...row.cells.map((cell, i) => (cell === null ? "" : valueText(cell, screen.columns[i])))]
    return words.some((word) => word?.toLowerCase().includes(needle))
  })
  const rows = found.map((row) => {
    const title = row.title ?? titles[row.flow] ?? row.flow
    return {
      key: row.run,
      cells: [
        <span className="of-run-cell"><Link href={runHref(row.run)} className="of-link">{title}</Link>{row.title ? <span>{titles[row.flow] ?? row.flow}</span> : null}</span>,
        <Status status={row.status} />,
        ...row.cells.map((cell, i) => (cell === null || cell === "" ? <span className="of-none">None</span> : <Value value={cell} look={screen.columns[i]} label={screen.columns[i]?.title ?? ""} compact />)),
      ],
      sort: [title, statusLook(row.status).label, ...row.cells.map((cell) => (typeof cell === "boolean" ? Number(cell) : cell === "" ? null : cell))],
    }
  })
  const byRun = new Map(found.map((row) => [row.run, row]))
  const sheet = {
    head: ["Run", "Flow", "Status", ...screen.columns.map((column) => column.title)],
    row: (key: string) => { const row = byRun.get(key); return row ? [row.title ?? row.run, titles[row.flow] ?? row.flow, statusLook(row.status).label, ...row.cells.map(cellOf)] : [] },
  }
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        {filtered ? <div className="of-filter"><Input label="Filter rows" placeholder="Filter rows" value={filter} onChange={setFilter} /></div> : null}
        {rows.length ? <DataTable label={`${screen.title} table`} columns={[{ title: "Run" }, { title: "Status" }, ...screen.columns.map((column) => ({ title: column.title, look: column }))]} rows={rows} sheet={sheet} /> : <p className="of-note" role="status">No row matches.</p>}
        {screen.total > screen.rows.length ? <p className="of-note">The newest {screen.rows.length} of {screen.total} runs are shown.</p> : null}
      </div>
    </div>
  )
}
