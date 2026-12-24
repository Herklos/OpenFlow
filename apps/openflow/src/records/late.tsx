import type { Json, KindDef } from "../../../../src/flow/types.ts"
import { plural } from "../model/format.ts"
import { localDay } from "../views/model/calendar.ts"
import { daysLate } from "./model/records.ts"

/** Beside a date: how far an open record is past it. */
export function Late({ kind, record, name }: { kind: KindDef; record: { status: string; fields: Record<string, Json> }; name: string }) {
  const days = daysLate(kind, record, name, localDay(new Date()))
  return days ? <span className="of-late">{plural(days, "day")} late</span> : null
}
