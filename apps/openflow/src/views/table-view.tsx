import { Link } from "expo-router"
import type { ScreenPayload, TableCell } from "../../../../src/flow/web/contract.ts"
import { Empty } from "../ui/banner"
import { Status } from "../ui/status"
import { runHref } from "./model/screens.ts"

type Table = Extract<ScreenPayload, { type: "table" }>

const show = (cell: TableCell) => (cell === null || cell === "" ? <span className="none">None</span> : typeof cell === "boolean" ? (cell ? "Yes" : "No") : cell)

export function TableView({ screen }: { screen: Table }) {
  if (!screen.rows.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No runs yet" body="Each run of these flows is a row here." /></div></div>
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <div className="of-table" tabIndex={0} role="group" aria-label={`${screen.title} table`}>
          <table>
            <thead>
              <tr><th scope="col">Run</th><th scope="col">Status</th>{screen.columns.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {screen.rows.map((row) => {
                const title = row.title ?? titles[row.flow] ?? row.flow
                return (
                  <tr key={row.run}>
                    <th scope="row"><Link href={runHref(row.run)} className="of-link">{title}</Link>{row.title ? <span>{titles[row.flow] ?? row.flow}</span> : null}</th>
                    <td><Status status={row.status} /></td>
                    {row.cells.map((cell, i) => <td key={i} className={typeof cell === "number" ? "num" : undefined}>{show(cell)}</td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {screen.total > screen.rows.length ? <p className="of-note">The newest {screen.rows.length} of {screen.total} runs are shown.</p> : null}
      </div>
    </div>
  )
}
