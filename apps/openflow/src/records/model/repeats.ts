// Records whose date comes back: the dates of a month, and the next one. Worked out here as the engine does it. Pure.
import { dayPart, nextOccurrence, occurrences, OCCURRENCES_MAX } from "../../../../../src/flow/calendar/repeat.ts"
import type { Json, KindDef } from "../../../../../src/flow/types.ts"
import { shiftDay, shiftMonth } from "../../views/model/calendar.ts"
import type { RecordRow } from "./records.ts"

export const repeatsOn = (kind: KindDef, field: string): boolean => kind.repeat?.from === field

/** The next date from today on. None when the record is finished, holds no rhythm or its last date has passed. */
export function nextDate(kind: KindDef, record: { status: string; fields: Record<string, Json> }, today: string): string | undefined {
  if (!kind.repeat || !record.fields[kind.repeat.every] || kind.statuses.find((s) => s.id === record.status)?.done) return
  try { return nextOccurrence(kind.repeat, record.fields, shiftDay(today, -1)) ?? undefined } catch { return }
}

/** One row for each date that falls in the weeks of a month. A record whose dates can not be read keeps its own row. */
export function eachDate(kind: KindDef, records: RecordRow[], month: string): RecordRow[] {
  const { repeat } = kind
  if (!repeat) return records
  const [from, to] = [shiftDay(`${month}-01`, -6), shiftDay(`${shiftMonth(month, 1)}-01`, 5)]
  let left = OCCURRENCES_MAX
  return records.flatMap((record) => {
    if (!record.fields[repeat.from]) return [record]
    try {
      const dates = occurrences(repeat, record.fields, from, to, undefined, left)
      left -= dates.length
      return dates.map((date) => ({ ...record, occurrence: dayPart(date), fields: { ...record.fields, [repeat.from]: date } }))
    } catch { return [record] }
  })
}
