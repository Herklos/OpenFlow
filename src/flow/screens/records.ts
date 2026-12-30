// The records screen: the rows of one kind, placed for a board, a table, a calendar or a tree.
import { dayPart, occurrences, OCCURRENCES_MAX } from "../calendar/repeat.ts"
import { addDays, daysBetween, parseWhen } from "../def/functions/dates.ts"
import { currentZone } from "../time/zone.ts"
import { weeks } from "./calendar.ts"
import { dayOf } from "./metrics.ts"
import { queryRecords } from "../records/list.ts"
import { loadKinds } from "../records/kinds.ts"
import { refsOf } from "../records/links.ts"
import { treeFields } from "../records/screen.ts"
import { problemText, type StoredRecord } from "../records/store.ts"
import type { Json, KindDef, Repeat, Screen } from "../types.ts"
import type { RecordGroup, RecordRow } from "../web/contract.ts"
import { cut, type Report, type ScreenData } from "./data.ts"
import { newest, newestOfEach, ofWeeks, SHOWN_MAX } from "./shown.ts"

type RecordsScreen = Screen & { type: "records" }

const valueOf = (record: StoredRecord, name: string): Json =>
  (name === "id" || name === "title" || name === "status" || name === "created_at" || name === "updated_at" || name === "updated_by" ? record[name] : record.fields[name] ?? null)

const short = (value: Json): Json => (typeof value === "string" ? cut(value) : value)

const groupId = (value: Json): string => (value === null || value === "" ? "" : typeof value === "string" ? value : JSON.stringify(value))

/** Declared values first, so an empty column can still take a card; then whatever else the records hold. */
function groupsOf(def: KindDef, by: string, records: StoredRecord[]): RecordGroup[] {
  const spec = Object.hasOwn(def.fields, by) ? def.fields[by]! : undefined
  const declared: Omit<RecordGroup, "count">[] = by === "status"
    ? def.statuses.map((s) => ({ id: s.id, title: s.title ?? s.id, value: s.id, done: s.done }))
    : spec && spec.type !== "link" && spec.enum ? spec.enum.map((v) => ({ id: groupId(v), title: groupId(v), value: v }))
    : spec?.type === "boolean" ? [false, true].map((v) => ({ id: String(v), title: v ? "Yes" : "No", value: v }))
    : []
  const groups = new Map(declared.map((g) => [g.id, { ...g, count: 0 }]))
  for (const record of records) {
    const value = valueOf(record, by)
    const id = groupId(value)
    let group = groups.get(id)
    if (!group) groups.set(id, (group = { id, title: id === "" ? "None" : cut(id), value, count: 0 }))
    group.count++
  }
  return [...groups.values()]
}

/** One row for each date of a repeating record inside the weeks shown. A span keeps its length. */
function repeated(rows: RecordRow[], row: RecordRow, record: StoredRecord, repeat: Repeat, until: string | undefined, range: { from: string; to: string }, budget: { left: number }, report: Report): void {
  let dates: string[]
  try {
    dates = occurrences(repeat, record.fields, range.from, range.to, currentZone(), budget.left + 1)
  } catch (error) {
    report.add(record.id, (error as Error).message)
    rows.push(row)
    return
  }
  if (dates.length > budget.left) report.add("date_field", `only the first ${OCCURRENCES_MAX} dates of repeating records are shown`)
  // `repeat.until` ends the series, not one date of it.
  const length = until === repeat.until || !row.until ? undefined : daysBetween(parseWhen(dayPart(row.date!))!, parseWhen(dayPart(row.until))!)
  for (const date of dates.slice(0, budget.left)) {
    const { until: _, ...one } = row
    rows.push({ ...one, date, occurrence: dayPart(date), ...(length === undefined ? {} : { until: addDays(parseWhen(dayPart(date))!, length) }) })
  }
  budget.left -= Math.min(dates.length, budget.left)
}

export function records(data: ScreenData, screen: RecordsScreen, report: Report, month?: string) {
  const kinds = loadKinds(data.root)
  const def = kinds.find((k) => k.name === screen.kind)?.def
  const empty = { type: "records" as const, view: screen.view, columns: [], total: 0, rows: [] as RecordRow[], refs: {} }
  if (!def) {
    report.add("kind", `kind "${screen.kind}" is missing or invalid: openflow validate`)
    return { ...empty, kind: { name: screen.kind, title: screen.kind, title_field: "title", statuses: [], fields: {} } }
  }
  const kind = { name: def.name, title: def.title ?? def.name, title_field: def.title_field, statuses: def.statuses, fields: def.fields, ...(def.repeat ? { repeat: def.repeat } : {}) }
  let found: ReturnType<typeof queryRecords>
  try {
    found = queryRecords(data.root, kinds, { kind: def.name, where: screen.where })
  } catch (error) {
    report.add("where", (error as Error).message)
    return { ...empty, kind }
  }
  for (const problem of found.problems) if (problem.severity === "error") report.add(problem.file, problemText(problem))

  if (!found.total && screen.where) {
    const all = queryRecords(data.root, kinds, { kind: def.name }).total
    return { ...empty, kind, ...(all ? { hidden: all } : {}) }
  }
  const names = screen.columns ?? Object.keys(def.fields)
  const groupBy = screen.view === "board" ? screen.group_by ?? "status" : screen.view === "tree" ? screen.group_by ?? treeFields(def)[0] : undefined
  const dateField = screen.view === "calendar" ? screen.date_field ?? "created_at" : undefined
  const groups = screen.view === "board" ? groupsOf(def, groupBy!, found.records) : undefined
  const ids = new Set(found.records.map((r) => r.id))
  const range = weeks(month ?? dayOf(data.now).slice(0, 7))
  const shown = groupBy && screen.view === "board" ? newestOfEach(found.records, (record) => groupId(valueOf(record, groupBy)))
    : dateField ? ofWeeks(def, found.records, dateField, screen.until, range)
    : newest(found.records)
  const rows: RecordRow[] = []
  const budget = { left: OCCURRENCES_MAX }
  for (const record of shown.records) {
    // One record can have many dates in a month.
    if (rows.length >= SHOWN_MAX) break
    const row: RecordRow = {
      id: record.id, title: cut(record.title), status: record.status, updated_at: record.updated_at, updated_by: record.updated_by, hash: record.hash,
      values: Object.fromEntries(names.map((name) => [name, short(valueOf(record, name))])),
    }
    if (record.broken) row.broken = true
    if (screen.view === "board") row.group = groupId(valueOf(record, groupBy!))
    if (dateField) {
      const date = valueOf(record, dateField)
      if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date)) row.date = date
      const last = screen.until === undefined ? undefined : valueOf(record, screen.until)
      // An end before the start says nothing about which days are meant.
      if (row.date && typeof last === "string" && /^\d{4}-\d{2}-\d{2}/.test(last) && last >= row.date) row.until = last
    }
    if (screen.view === "tree") {
      const parent = valueOf(record, groupBy!)
      if (typeof parent === "string" && ids.has(parent) && parent !== record.id) row.parent = parent
    }
    if (def.repeat && dateField === def.repeat.from && row.date) repeated(rows, row, record, def.repeat, screen.until, range, budget, report)
    else rows.push(row)
  }
  return {
    ...empty, kind, total: found.total, ...(shown.cut ? { cut: shown.cut } : {}), rows, refs: refsOf(data.root, kinds, shown.records),
    columns: names.map((name) => ({ id: name, title: `${name[0]!.toUpperCase()}${name.slice(1).replace(/_/g, " ")}` })),
    ...(groupBy ? { group_by: groupBy } : {}), ...(dateField ? { date_field: dateField } : {}), ...(dateField && screen.until ? { until_field: screen.until } : {}), ...(groups ? { groups } : {}),
  }
}
