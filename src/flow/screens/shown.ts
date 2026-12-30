// Which records go to a screen when there are more than it takes: the newest, not the first ever made.
import { occurrences } from "../calendar/repeat.ts"
import { addDays, parseWhen } from "../def/functions/dates.ts"
import type { Json, KindDef } from "../types.ts"
import type { Cut } from "../web/contract.ts"
import { recordView } from "../records/query.ts"
import type { StoredRecord } from "../records/store.ts"

/** Records sent to a screen at most. */
export const SHOWN_MAX = 1000
/** Cards sent per column of a board that is cut; its count has them all. */
export const CARDS_MAX = 100

export type Shown = { records: StoredRecord[]; /** Left out when every record is there. */ cut?: Cut }

/** `records` come in the order they were made, and stay in it. */
export const newest = (records: StoredRecord[], max = SHOWN_MAX): Shown =>
  records.length <= max ? { records } : { records: records.slice(-max), cut: "newest" }

/** The newest of each column, so that no column looks empty because another is long. */
export function newestOfEach(records: StoredRecord[], column: (record: StoredRecord) => string): Shown {
  const taken = new Map<string, number>()
  const out: StoredRecord[] = []
  for (let i = records.length - 1; i >= 0 && out.length < SHOWN_MAX; i--) {
    const id = column(records[i]!)
    const n = taken.get(id) ?? 0
    if (n >= CARDS_MAX) continue
    taken.set(id, n + 1)
    out.push(records[i]!)
  }
  return out.length === records.length ? { records } : { records: out.reverse(), cut: "columns" }
}

const day = (value: Json | undefined): string | undefined => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined)

/** Those with a date in the weeks a calendar shows, whenever they were made. */
export function ofWeeks(def: KindDef, records: StoredRecord[], field: string, until: string | undefined, weeks: { from: string; to: string }): Shown {
  if (records.length <= SHOWN_MAX) return { records }
  // A time near midnight may be another day where the page is read.
  const [from, to] = [addDays(parseWhen(weeks.from)!, -1), addDays(parseWhen(weeks.to)!, 1)]
  const touches = (record: StoredRecord): boolean => {
    const values = recordView(record)
    const first = day(values[field])
    if (!first) return false
    if (def.repeat?.from === field) {
      // A rhythm that cannot be read is shown as the record's own date, with its problem.
      try { return occurrences(def.repeat, record.fields, from, to, undefined, 1).length > 0 } catch { return true }
    }
    return first <= to && (until === undefined ? first : day(values[until]) ?? first) >= from
  }
  const found = newest(records.filter(touches))
  return { records: found.records, cut: found.cut ?? "month" }
}
