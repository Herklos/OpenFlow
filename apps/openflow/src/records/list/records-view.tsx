// The records of one kind as a board, a table, a calendar or a tree. The records page and the screens of a domain
// or a flow both draw through this.
import { Link, type Href } from "expo-router"
import type { DashboardBlock } from "../../../../../src/flow/types.ts"
import { Empty } from "../../ui/banner"
import { kindTitle, type RecordsData } from "../model/records.ts"
import { RecordBoard } from "./record-board"
import { RecordCalendar } from "./record-calendar"
import { RecordTable } from "./record-table"
import { RecordTree } from "./record-tree"
import "../../styles/records/records.css"

export type { RecordsData }

export function RecordsView({ data, month, embedded, more }: { data: RecordsData; month?: string; embedded?: DashboardBlock["width"]; more?: Href }) {
  const name = kindTitle(data.kind).toLowerCase()
  // A month without a date of a record that repeats is still a calendar.
  if (!data.records.length && !(data.view === "calendar" && data.total)) {
    return (
      <div className="of-view-scroll"><div className="of-column">
        <Empty title={data.hidden ? `No ${name} here now` : `No ${name} yet`} body={data.hidden ? `This screen shows only some ${name}. ${data.hidden} ${data.hidden === 1 ? "does" : "do"} not match it.` : "Add one here, or let a flow write them."} action={<Link href={`/records?kind=${encodeURIComponent(data.kind.name)}`} className="of-link">Open {name}</Link>} />
      </div></div>
    )
  }
  // A dashboard block is a glance: a few rows, and a link to the whole.
  const limit = embedded ? (data.view === "board" ? 3 : 8) : undefined
  const body = data.view === "board" ? <RecordBoard data={data} limit={limit} />
    : data.view === "calendar" ? <RecordCalendar data={data} month={month} embedded={embedded} />
    : data.view === "tree" ? <RecordTree data={data} />
    : <RecordTable data={data} limit={limit} />
  return (
    <>
      {body}
      {more && limit && data.records.length > limit ? <p className="of-block-more"><Link href={more} className="of-link">See all {name}</Link></p> : null}
      {data.total > new Set(data.records.map((r) => r.id)).size && !(data.view === "calendar" && data.kind.repeat) ? <p className="of-note of-rec-more">The newest {data.records.length} of {data.total} are shown.</p> : null}
    </>
  )
}
