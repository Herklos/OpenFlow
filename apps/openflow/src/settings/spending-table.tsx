import type { ReactNode } from "react"
import type { LimitRow } from "../../../../src/flow/web/contract.ts"
import { Button } from "../ui/button"
import { StatusMark } from "../ui/status"
import { Meter } from "./kit/meter"
import { capReached, capShare, dollars, forecastText, leftText, rowKey, rowTitle, unpricedText, willPass } from "./spending.ts"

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
          const ahead = forecastText(row)
          const cap = row.day_cost_usd === null ? "No cap" : dollars(row.day_cost_usd)
          return (
            <tr role="row" key={rowKey(row)} className={[editing === rowKey(row) ? "editing" : "", willPass(row) ? "ahead" : ""].filter(Boolean).join(" ") || undefined}>
              <th role="rowheader" scope="row" className="name">{rowTitle(row)}</th>
              <td role="cell" className="spent" data-label="Spent today">
                <span>{dollars(row.spent)}</span>
                {ahead ? <span className={willPass(row) ? "sub strong" : "sub"}>{ahead}{willPass(row) ? ", over the cap" : ""}</span> : null}
                {row.unknown ? <span className="sub">{unpricedText(row.unknown)}</span> : null}
              </td>
              <td role="cell" className="cap" data-label="Daily cap">
                {editing === rowKey(row) ? editor(row) : (
                  <span className="value">
                    <span>{cap}</span>
                    <Button small label={`${row.day_cost_usd === null ? "Set cap" : "Change"}, daily, ${rowTitle(row)}`} onPress={() => onEdit(row)}>{row.day_cost_usd === null ? "Set cap" : "Change"}</Button>
                  </span>
                )}
              </td>
              <td role="cell" className={row.day_cost_usd === null ? "left none" : "left"}>
                <span className={reached ? "said strong" : "said"}>
                  {reached ? <StatusMark status="paused" /> : null}
                  {leftText(row)}
                </span>
                {row.day_cost_usd === null ? null : <Meter share={capShare(row)} full={reached} />}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
