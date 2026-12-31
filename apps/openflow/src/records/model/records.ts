// What the record views work out before they draw: columns, branches, days and moves. Pure.
import type { FieldSpec, Gesture, InputSpec, Json, KindDef, RecordView } from "../../../../../src/flow/types.ts"
import type { RecordRef, RecordsPayload, ScreenPayload } from "../../../../../src/flow/web/contract.ts"
import { add, round } from "../../../../../src/flow/def/functions/add.ts"
import { byUnit } from "../../../../../src/flow/def/value/unit.ts"
import { plainName, valueText } from "../../data/format.ts"
import { plural } from "../../model/format.ts"
import { localDay } from "../../views/model/calendar.ts"
import type { Stay } from "../../views/model/stays.ts"
import { nextDate, repeatsOn } from "./repeats.ts"

export type Refs = Record<string, RecordRef>
/** A record in a list, without its text. */
export type RecordRow = RecordsPayload["records"][number] & { /** In a calendar, a row for each date of a record that repeats. */ occurrence?: string }
/** What every record view draws, from the records page or from a screen. `counts` has the size of columns that were cut. */
export type RecordsData = { kind: KindDef; view: RecordView; group_by: string; date_field?: string; /** The date a record lasts to. */ until_field?: string; columns: string[]; records: RecordRow[]; total: number; /** Why some are left out. */ cut?: RecordsPayload["cut"]; refs: Refs; counts?: Record<string, number>; hidden?: number }

/** A screen names its values by column; the views read them as fields of a record. */
export function fromScreen(screen: Extract<ScreenPayload, { type: "records" }>): RecordsData {
  const { kind, group_by: by = "status", date_field, until_field, groups } = screen
  const values = new Map(groups?.map((g) => [g.id, g.value]))
  const placed = by !== "status" && screen.view !== "table"
  return {
    kind: { version: 1, prefix: "", ...kind }, view: screen.view, group_by: by, date_field, until_field, columns: screen.columns.map((c) => c.id), total: screen.total, cut: screen.cut, refs: screen.refs, hidden: screen.hidden,
    records: screen.rows.map(({ values: fields, group, date, until, parent, ...row }) => ({
      ...row, kind: kind.name, created_at: "",
      fields: {
        ...fields,
        ...(placed && group !== undefined ? { [by]: values.get(group) ?? null } : {}),
        ...(date_field && date !== undefined ? { [date_field]: date } : {}),
        ...(until_field && until !== undefined ? { [until_field]: until } : {}),
        ...(screen.view === "tree" && parent !== undefined ? { [by]: parent } : {}),
      },
    })),
    counts: groups && Object.fromEntries(groups.map((g) => [columnId(g.value === "" ? null : g.value), g.count])),
  }
}

/** What the view leaves out, in words. A cut column of a board says so itself. */
export function cutText({ cut, records, total, kind }: Pick<RecordsData, "cut" | "records" | "total" | "kind">): string {
  const shown = new Set(records.map((record) => record.id)).size
  if (cut === "newest") return `The newest ${shown} of ${total} are shown.`
  if (cut === "month") return `${shown} of ${total} ${kindTitle(kind).toLowerCase()} have a date in these weeks.`
  return ""
}
type LinkSpec = Extract<FieldSpec, { type: "link" }>

export const recordHref = (id: string) => `/record?id=${encodeURIComponent(id)}` as const
export const isLink = (spec: FieldSpec | undefined): spec is LinkSpec => spec?.type === "link"
export const fieldSpec = (kind: KindDef, name: string): FieldSpec | undefined => (Object.hasOwn(kind.fields, name) ? kind.fields[name] : undefined)
export const fieldValue = (record: { fields: Record<string, Json> }, name: string): Json => (Object.hasOwn(record.fields, name) ? record.fields[name]! : null)
export const fieldTitle = (kind: KindDef, name: string): string => (name === "status" ? "Status" : (fieldSpec(kind, name) as { title?: string } | undefined)?.title ?? plainName(name))
export const kindTitle = (kind: KindDef): string => kind.title ?? plainName(kind.name)

/** One record of a kind, inside a sentence: `household-task` reads "household task". */
export const kindWord = (name: string): string => name.replace(/[-_]+/g, " ")

/** The ids a link field holds, one or many. */
export const linkIds = (value: Json | undefined): string[] => (Array.isArray(value) ? value : [value]).filter((id): id is string => typeof id === "string" && id !== "")

export function refTitle(refs: Refs, id: string): string {
  const ref = Object.hasOwn(refs, id) ? refs[id] : undefined
  return ref?.missing ? `${id} (missing)` : ref?.title ?? id
}

export function statusTitle(kind: KindDef, id: string): string {
  const found = kind.statuses.find((s) => s.id === id)
  return found?.title ?? plainName(id)
}

/** The kind's order, finished ones last. */
export const orderedStatuses = (kind: KindDef) => [...kind.statuses].sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)))

/** The link a tree hangs on. One to many records is no parent: a task waits for several others. */
export const selfLink = (kind: KindDef): string | undefined => {
  const own = Object.entries(kind.fields).filter(([, spec]) => isLink(spec) && !spec.many && spec.kind === kind.name).map(([name]) => name)
  return own.includes("parent") ? "parent" : own[0]
}

export const dateField = (kind: KindDef): string | undefined =>
  Object.entries(kind.fields).find(([, spec]) => !isLink(spec) && (spec.format === "date" || spec.format === "datetime"))?.[0]

/** A few fields that read in one line. */
export const defaultColumns = (kind: KindDef): string[] =>
  readable(kind).slice(0, 4)

const readable = (kind: KindDef): string[] =>
  Object.entries(kind.fields)
    .filter(([name, spec]) => name !== "title" && name !== "status" && (isLink(spec) || (spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline")))
    .map(([name]) => name)

/** Fields to choose from in a table, and the ones shown until the person chooses: the first that hold something. */
export function tableColumns(kind: KindDef, records: RecordRow[], chosen: string[] = []): { all: string[]; shown: string[] } {
  const all = readable(kind)
  const kept = all.filter((name) => chosen.includes(name))
  if (kept.length) return { all, shown: kept }
  return { all, shown: all.filter((name) => records.some((record) => !isBlank(fieldValue(record, name)))).slice(0, 7) }
}

export const isBlank = (value: Json): boolean => value === null || value === "" || (Array.isArray(value) && !value.length)

export const isMoney = (kind: KindDef, name: string): boolean => {
  const spec = fieldSpec(kind, name)
  return Boolean(spec && !isLink(spec) && spec.type === "number" && spec.format === "money")
}

/** The sum of a money field, in its own words, one for each currency. Nothing when no record has one. */
export function totalText(kind: KindDef, name: string, records: RecordRow[]): string | undefined {
  if (!records.some((record) => typeof fieldValue(record, name) === "number")) return
  return byUnit(kind, name, records).map((one) => {
    const amounts = one.records.map((record) => fieldValue(record, name)).filter((value) => typeof value === "number")
    return valueText(round(add(amounts), 2), { ...fieldSpec(kind, name) as InputSpec, unit: one.unit }).replace(/\.00(?!\d)/, "")
  }).join(" and ")
}

const DAY = 86_400_000

/** The value of a `deadline` field that can be late. The first of many dates is never late: the next one comes. */
function deadlineValue(kind: KindDef, record: { status: string; fields: Record<string, Json> }, name: string): Json {
  const spec = fieldSpec(kind, name)
  if (!spec || isLink(spec) || !spec.deadline || kind.repeat?.from === name || kind.statuses.find((s) => s.id === record.status)?.done) return null
  return fieldValue(record, name)
}

/** How many days an open record is past the day of a `deadline` field. */
export function daysLate(kind: KindDef, record: { status: string; fields: Record<string, Json> }, name: string, today: string): number {
  const day = dayOf(deadlineValue(kind, record, name))
  return day && day < today ? Math.round((Date.parse(today) - Date.parse(day)) / DAY) : 0
}

/** The late mark: the days past, or only "late" once a time of today has passed. Empty when it is not late. */
export function lateText(kind: KindDef, record: { status: string; fields: Record<string, Json> }, name: string, today: string, now = Date.now()): string {
  const days = daysLate(kind, record, name, today)
  if (days) return `${plural(days, "day")} late`
  const value = deadlineValue(kind, record, name)
  return typeof value === "string" && /^.{10}[T ]/.test(value) && Date.parse(value) <= now ? "late" : ""
}

/** The nearest day an open record has to meet, and which field says so. */
export function deadlineOf(kind: KindDef, record: { status: string; fields: Record<string, Json> }, today: string): { field?: string; day?: string } {
  const days = Object.entries(kind.fields).flatMap(([field, spec]) => {
    const day = !isLink(spec) && spec.deadline ? dayOf((repeatsOn(kind, field) && nextDate(kind, record, today)) || fieldValue(record, field)) : undefined
    return day ? [{ field, day }] : []
  })
  return days.sort((a, b) => a.day.localeCompare(b.day))[0] ?? {}
}

export type Column = { id: string; title: string; value: Json; count: number; cards: RecordRow[] }

/** Cards move between columns of one value each. */
export function movable(kind: KindDef, by: string): boolean {
  if (by === "status") return true
  const spec = fieldSpec(kind, by)
  if (!spec) return false
  return isLink(spec) ? !spec.many : spec.type !== "json"
}

const groupOf = (record: RecordRow, by: string): Json => {
  if (by === "status") return record.status
  const value = fieldValue(record, by)
  return value === "" || (Array.isArray(value) && !value.length) ? null : value
}
export const columnId = (value: Json): string => (value === null ? "unset" : `v:${JSON.stringify(value)}`)

export function groupColumns(kind: KindDef, by: string, records: RecordRow[], refs: Refs): Column[] {
  const spec = by === "status" ? undefined : fieldSpec(kind, by)
  const title = (value: Json): string => {
    if (value === null) return `No ${fieldTitle(kind, by).toLowerCase()}`
    if (by === "status") return statusTitle(kind, String(value))
    if (isLink(spec)) return linkIds(value).map((id) => refTitle(refs, id)).join(", ")
    return valueText(value, spec)
  }
  const columns = new Map<string, Column>()
  const column = (value: Json) => {
    const id = columnId(value)
    let found = columns.get(id)
    if (!found) columns.set(id, found = { id, title: title(value), value, count: 0, cards: [] })
    return found
  }
  if (by === "status") for (const status of orderedStatuses(kind)) column(status.id)
  else if (spec && !isLink(spec)) {
    for (const value of spec.enum ?? (spec.type === "boolean" ? [true, false] : [])) column(value)
  }
  const declared = columns.size
  for (const record of records) {
    const found = column(groupOf(record, by))
    found.cards.push(record)
    found.count++
  }
  const all = [...columns.values()]
  // What the file names keeps its order. Values only found in records are sorted, and "not set" is last.
  const extra = all.slice(declared).sort((a, b) => Number(a.value === null) - Number(b.value === null) || a.title.localeCompare(b.title, undefined, { numeric: true }))
  return [...all.slice(0, declared), ...extra]
}

export type Change = { status: string } | { fields: Record<string, Json> }
export const moveChange = (by: string, value: Json): Change => (by === "status" ? { status: String(value) } : { fields: { [by]: value } })

export const moveGesture = (record: RecordRow, by: string, value: Json): Gesture =>
  ({ type: "record", action: "update", kind: record.kind, id: record.id, ...moveChange(by, value), base: record.hash })

/** A change shown before the server has it. It holds only while the record is still the one it was made on. */
export type Pending = Record<string, { base: string; change: Change }>

export const applyPending = (records: RecordRow[], pending: Pending): RecordRow[] =>
  records.map((record) => {
    const found = Object.hasOwn(pending, record.id) ? pending[record.id] : undefined
    if (!found || found.base !== record.hash) return record
    return "status" in found.change ? { ...record, status: found.change.status } : { ...record, fields: { ...record.fields, ...found.change.fields } }
  })

export const conflictText = (id: string) => `Someone changed ${id} meanwhile. It was reloaded.`

export type TreeNode = { key: string; label: string; record?: RecordRow; note?: string; children: TreeNode[] }

/** Records under the record their `by` field names. Every record appears once, also when links run in a circle. */
function forest(by: string, records: RecordRow[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(records.map((record) => [record.id, { key: record.id, label: record.title || record.id, record, children: [] }]))
  const parent = new Map<string, string>()
  const under = new Map<string, string[]>()
  for (const record of records) {
    const up = linkIds(fieldValue(record, by))[0]
    if (up === undefined) continue
    if (!nodes.has(up)) { nodes.get(record.id)!.note = `Under ${up}, which is not in this list`; continue }
    parent.set(record.id, up)
    const list = under.get(up)
    if (list) list.push(record.id); else under.set(up, [record.id])
  }
  const seen = new Set<string>()
  const grow = (root: string): TreeNode => {
    seen.add(root)
    const queue = [root]
    for (let i = 0; i < queue.length; i++) {
      for (const child of under.get(queue[i]!) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        nodes.get(queue[i]!)!.children.push(nodes.get(child)!)
        queue.push(child)
      }
    }
    return nodes.get(root)!
  }
  const roots = records.filter((record) => !parent.has(record.id)).map((record) => grow(record.id))
  for (const record of records) {
    if (seen.has(record.id)) continue
    // Walk up until a step repeats: that record is on the circle.
    const walked = new Set<string>()
    let at = record.id
    while (!walked.has(at)) { walked.add(at); at = parent.get(at)! }
    const node = grow(at)
    node.note = "Its links run in a circle"
    roots.push(node)
  }
  return roots
}

export function buildTree(kind: KindDef, by: string, records: RecordRow[], refs: Refs): TreeNode[] {
  const spec = by === "status" ? undefined : fieldSpec(kind, by)
  if (isLink(spec) && spec.kind === kind.name) return forest(by, records)
  return groupColumns(kind, by, records, refs)
    .filter((column) => column.count)
    .map((column) => ({ key: column.id, label: column.title, children: column.cards.map((record) => ({ key: record.id, label: record.title || record.id, record, children: [] })) }))
}

export type RecordDay = { key: string; record: RecordRow }

/** The day a value falls on for the reader, or nothing when it is no date. */
export function dayOf(value: Json): string | undefined {
  if (typeof value !== "string") return
  const found = /^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))($|[T ])/.exec(value)
  if (!found) return
  if (!/T.*(Z|[+-]\d{2}:?\d{2})$/.test(value)) return found[1]
  const at = new Date(value)
  return Number.isNaN(at.getTime()) ? found[1] : localDay(at)
}

/** With `until`, a record that says its last day is a stay. One that does not, or that would end before it begins, is on its first day. */
export function recordDays(records: RecordRow[], field: string, until?: string): { days: Map<string, RecordDay[]>; stays: Stay<RecordDay>[]; undated: number } {
  const days = new Map<string, RecordDay[]>()
  const stays: Stay<RecordDay>[] = []
  let undated = 0
  for (const record of records) {
    const day = dayOf(fieldValue(record, field))
    if (!day) { undated++; continue }
    const key = record.occurrence ? `${record.id} ${record.occurrence}` : record.id
    const to = until ? dayOf(fieldValue(record, until)) : undefined
    if (to && to >= day) { stays.push({ key, entry: { key, record }, from: day, to }); continue }
    const list = days.get(day)
    if (list) list.push({ key, record }); else days.set(day, [{ key, record }])
  }
  return { days, stays, undated }
}
