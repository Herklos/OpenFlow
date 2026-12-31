import type { Json, KindDef } from "../../../../src/flow/types.ts"
import { dateText } from "../data/format.ts"
import { localDay } from "../views/model/calendar.ts"
import { dayOf, fieldValue, lateText } from "./model/records.ts"
import { nextDate, repeatsOn } from "./model/repeats.ts"

/** Beside a date: how far an open record is past it, or the next date of one that repeats. */
export function Late({ kind, record, name }: { kind: KindDef; record: { status: string; fields: Record<string, Json> }; name: string }) {
  const today = localDay(new Date())
  if (repeatsOn(kind, name)) {
    const next = nextDate(kind, record, today)
    const day = next?.slice(0, 10)
    return day && day !== dayOf(fieldValue(record, name)) ? <span className="of-next">next {dateText(day, "date")}</span> : null
  }
  const late = lateText(kind, record, name, today)
  return late ? <span className="of-late">{late}</span> : null
}
