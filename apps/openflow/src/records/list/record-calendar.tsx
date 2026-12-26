import { Link, useRouter } from "expo-router"
import type { DashboardBlock } from "../../../../../src/flow/types.ts"
import { Month } from "../../blocks/month"
import { plural } from "../../model/format.ts"
import { localDay, monthOf, shortDay } from "../../views/model/calendar.ts"
import { daysLate, fieldTitle, recordDays, recordHref, statusTitle } from "../model/records.ts"
import type { RecordsData } from "./records-view"

export function RecordCalendar({ data, month, embedded }: { data: RecordsData; month?: string; embedded?: DashboardBlock["width"] }) {
  const router = useRouter()
  const { kind, date_field, until_field } = data
  if (!date_field) return <div className="of-view-scroll"><div className="of-column"><p className="of-note">This kind has no date field, so there is no calendar. Add a field with format date to the kind file.</p></div></div>
  const { days, stays, undated } = recordDays(data.records, date_field, until_field)
  const note = undated ? <p className="of-note">{plural(undated, "record")} without a date in {fieldTitle(kind, date_field)} {undated === 1 ? "is" : "are"} not shown.</p> : null
  const today = localDay(new Date())
  return (
    <Month
      month={month ?? monthOf(today)}
      days={days}
      stays={stays}
      onMonth={(next) => router.setParams({ month: next })}
      note={note}
      embedded={embedded}
      draw={({ record }, tab, lasting) => {
        const title = record.title || record.id
        const late = Math.max(daysLate(kind, record, date_field, today), until_field ? daysLate(kind, record, until_field, today) : 0)
        const when = !lasting ? "" : lasting.from === lasting.to ? shortDay(lasting.from) : `${shortDay(lasting.from)} to ${shortDay(lasting.to)}`
        const state = `${statusTitle(kind, record.status)}${late ? `, ${plural(late, "day")} late` : ""}`
        const look = ["of-cal-run", late ? "late" : "", lasting ? "stay" : "", lasting?.before ? "before" : "", lasting?.after ? "after" : ""].filter(Boolean).join(" ")
        return (
          // The link passes tabIndex and title on to its anchor, though its types do not say so.
          <Link href={recordHref(record.id)} {...({ tabIndex: tab, title: `${state}: ${title}${when ? `, ${when}` : ""}` } as object)} className={look}><span>{title}</span>{when ? <span className="when"> {when}</span> : null}<span className="of-hidden">, {state}</span></Link>
        )
      }}
    />
  )
}
