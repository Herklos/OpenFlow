import { Link, useRouter } from "expo-router"
import type { DashboardBlock } from "../../../../../src/flow/types.ts"
import { Month } from "../../blocks/month"
import { plural } from "../../model/format.ts"
import { localDay, monthOf } from "../../views/model/calendar.ts"
import { daysLate, fieldTitle, recordDays, recordHref, statusTitle } from "../model/records.ts"
import type { RecordsData } from "./records-view"

export function RecordCalendar({ data, month, embedded }: { data: RecordsData; month?: string; embedded?: DashboardBlock["width"] }) {
  const router = useRouter()
  const { kind, date_field } = data
  if (!date_field) return <div className="of-view-scroll"><div className="of-column"><p className="of-note">This kind has no date field, so there is no calendar. Add a field with format date to the kind file.</p></div></div>
  const { days, undated } = recordDays(data.records, date_field)
  const note = undated ? <p className="of-note">{plural(undated, "record")} without a date in {fieldTitle(kind, date_field)} {undated === 1 ? "is" : "are"} not shown.</p> : null
  return (
    <Month
      month={month ?? monthOf(localDay(new Date()))}
      days={days}
      onMonth={(next) => router.setParams({ month: next })}
      note={note}
      embedded={embedded}
      draw={({ record }, tab) => {
        const title = record.title || record.id
        const late = daysLate(kind, record, date_field, localDay(new Date()))
        const state = `${statusTitle(kind, record.status)}${late ? `, ${plural(late, "day")} late` : ""}`
        return (
          // The link passes tabIndex and title on to its anchor, though its types do not say so.
          <Link href={recordHref(record.id)} {...({ tabIndex: tab, title: `${state}: ${title}` } as object)} className={late ? "of-cal-run late" : "of-cal-run"}><span>{title}</span><span className="of-hidden">, {state}</span></Link>
        )
      }}
    />
  )
}
