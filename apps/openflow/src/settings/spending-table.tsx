import type { ReactNode } from "react"
import type { LimitRow } from "../../../../src/flow/web/contract-settings.ts"
import { Button } from "../ui/button"
import { StatusMark } from "../ui/status"
import { Meter } from "./kit/meter"
import { capReached, capShare, dollars, leftText, rowKey, rowTitle, unpricedText } from "./spending.ts"

type Props = { label: string; rows: LimitRow[]; editing: string; editor: (row: LimitRow) => ReactNode; onEdit: (row: LimitRow) => void }

/** One level of caps. The roles are spelled out because a phone lays the rows out as blocks. */
export function SpendingTable({ label, rows, editing, editor, onEdit }: Props) {
  return (
    <table className="of-spend" role="table" aria-label={label}>
      <thead role="rowgroup">
        <tr role="row">
          {["Name", "Spent today", "Daily cap", "Left"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => {
          const reached = capReached(row)
          const cap = row.day_cost_usd === undefined ? "No cap" : dollars(row.day_cost_usd)
          return (
            <tr role="row" key={rowKey(row)} className={editing === rowKey(row) ? "editing" : undefined}>
              <th role="rowheader" scope="row" className="name">{rowTitle(row)}</th>
              <td role="cell" className="spent" data-label="Spent today">
                <span>{dollars(row.spent_usd)}</span>
                {row.unpriced ? <span className="sub">{unpricedText(row.unpriced)}</span> : null}
              </td>
              <td role="cell" className="cap" data-label="Daily cap">
                {editing === rowKey(row) ? editor(row) : (
                  <span className="value">
                    <span>{cap}</span>
                    <Button small label={`${row.day_cost_usd === undefined ? "Set" : "Change"} the daily cap for ${rowTitle(row)}`} onPress={() => onEdit(row)}>{row.day_cost_usd === undefined ? "Set cap" : "Change"}</Button>
                  </span>
                )}
              </td>
              <td role="cell" className={row.day_cost_usd === undefined && !row.paused ? "left none" : "left"}>
                <span className={reached || row.paused ? "said strong" : "said"}>
                  {reached || row.paused ? <StatusMark status="paused" /> : null}
                  {leftText(row)}
                </span>
                {row.day_cost_usd === undefined ? null : <Meter share={capShare(row)} full={reached} />}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
