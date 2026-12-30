// The figures screen: numbers over the records of one kind, and the same number per group or period.
import { isDateField } from "../def/domain/figures.ts"
import { loadKinds } from "../records/kinds.ts"
import { refsOf } from "../records/links.ts"
import { queryRecords } from "../records/list.ts"
import { recordView, select } from "../records/query.ts"
import { problemText, type StoredRecord } from "../records/store.ts"
import type { Json, KindDef, Look, Measure, Period, Screen } from "../types.ts"
import { byUnit, notIn } from "../def/value/unit.ts"
import type { FigureGroup, FigureValue } from "../web/contract.ts"
import { cut, type Report, type ScreenData } from "./data.ts"
import { dayOf } from "./metrics.ts"

export const PERIODS_MAX = 60
export const GROUPS_MAX = 20

type FiguresScreen = Screen & { type: "figures" }

const valueOf = (record: StoredRecord, name: string): Json => recordView(record)[name] ?? null
const round = (value: number) => Math.round(value * 100) / 100
const sentence = (name: string) => `${name[0]!.toUpperCase()}${name.slice(1).replace(/_/g, " ")}`
/** A choice as words, as the page writes it: `to_pay` reads "To pay", `sev1` stays. */
const choice = (value: string) => (/^[a-z]+([_-][a-z]+)*$/.test(value) ? sentence(value) : value)
const fieldTitle = (def: KindDef, name: string): string => {
  const spec = def.fields[name]
  return (spec && spec.type !== "link" ? spec.title : undefined) ?? sentence(name)
}

/** The local day of a date or a time, or nothing when it is neither. */
function dayValue(value: Json): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return
  const time = Date.parse(value)
  if (Number.isNaN(time)) return
  return value.length === 10 ? value : dayOf(time)
}

export function measured(def: KindDef, records: StoredRecord[], { as, of }: Measure): number | string | null {
  if (as === "count" || of === undefined) return records.length
  if (isDateField(def, of)) {
    const days = records.flatMap((r) => dayValue(valueOf(r, of)) ?? []).sort()
    return (as === "min" ? days[0] : days.at(-1)) ?? null
  }
  const numbers = records.map((r) => valueOf(r, of)).filter((v): v is number => typeof v === "number" && Number.isFinite(v))
  const sum = numbers.reduce((a, b) => a + b, 0)
  if (as === "sum") return round(sum)
  if (!numbers.length) return null
  if (as === "average") return round(sum / numbers.length)
  return as === "min" ? Math.min(...numbers) : Math.max(...numbers)
}

function lookOf(def: KindDef, { as, of }: Measure): Look {
  const spec = of === undefined || as === "count" ? undefined : def.fields[of]
  if (of === "created_at" || of === "updated_at") return { format: "date" }
  if (!spec || spec.type === "link") return {}
  return { ...(spec.format ? { format: spec.format } : {}), ...(spec.unit ? { unit: spec.unit } : {}) }
}

/** The records by unit, for a measure that has units of its own in each record. */
function apart(def: KindDef, records: StoredRecord[], { as, of }: Measure) {
  const spec = of === undefined || as === "count" ? undefined : def.fields[of]
  return spec && spec.type !== "link" && spec.unit_from ? byUnit(def, of!, records) : undefined
}

const withUnit = ({ unit: _, ...look }: Look, unit: string | undefined): Look => ({ ...look, ...(unit ? { unit } : {}) })

const measureTitle = (def: KindDef, { as, of }: Measure): string => {
  if (as === "count" || of === undefined) return "Count"
  const title = fieldTitle(def, of)
  return as === "sum" ? title : `${as === "average" ? "Average" : as === "min" ? "Smallest" : "Largest"} ${title.toLowerCase()}`
}

/** The first day of the period that holds `day`. */
export function periodStart(day: string, every: Period): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number]
  if (every === "week") {
    const at = new Date(Date.UTC(year, month - 1, date))
    at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7))
    return at.toISOString().slice(0, 10)
  }
  const first = every === "month" ? month : every === "quarter" ? month - ((month - 1) % 3) : 1
  return `${year}-${String(first).padStart(2, "0")}-01`
}

export function periodAfter(start: string, every: Period): string {
  const [year, month, date] = start.split("-").map(Number) as [number, number, number]
  const step = every === "month" ? 1 : every === "quarter" ? 3 : every === "year" ? 12 : 0
  return new Date(Date.UTC(year, month - 1 + step, date + (step ? 0 : 7))).toISOString().slice(0, 10)
}

export function periodTitle(start: string, every: Period): string {
  const year = start.slice(0, 4)
  if (every === "year") return year
  if (every === "quarter") return `Q${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1} ${year}`
  const at = new Date(`${start}T00:00:00Z`)
  return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC", ...(every === "week" ? { day: "numeric" } : {}) }).format(at)
}

const both = (...wheres: (string | undefined)[]): string | undefined => {
  const set = wheres.filter((w): w is string => w !== undefined)
  return set.length > 1 ? set.map((w) => `(${w})`).join(" && ") : set[0]
}

type Bucket = { id: string; title: string; records: StoredRecord[]; where?: string }

function periods(def: KindDef, records: StoredRecord[], field: string, every: Period) {
  const found = new Map<string, StoredRecord[]>()
  let undated = 0
  for (const record of records) {
    const day = dayValue(valueOf(record, field))
    if (!day) {
      undated++
      continue
    }
    const start = periodStart(day, every)
    found.set(start, [...(found.get(start) ?? []), record])
  }
  const starts = [...found.keys()].sort()
  const all: string[] = []
  if (starts.length) for (let at = starts[0]!; at <= starts.at(-1)!; at = periodAfter(at, every)) all.push(at)
  const shown = all.slice(-PERIODS_MAX)
  const earlier = starts.filter((s) => s < (shown[0] ?? "")).reduce((n, s) => n + found.get(s)!.length, 0)
  // A time would be read in the host's zone here and as text by `where`, so only plain dates get one.
  const plain = def.fields[field]?.type === "string" && (def.fields[field] as Look).format === "date"
  const buckets: Bucket[] = shown.map((start) => ({
    id: start, title: periodTitle(start, every), records: found.get(start) ?? [],
    ...(plain ? { where: `record.${field} >= "${start}" && record.${field} < "${periodAfter(start, every)}"` } : {}),
  }))
  return { buckets, undated, earlier }
}

/** In the kind's order where it has one, else the largest first; past the limit the rest is "Other". */
function categories(data: ScreenData, def: KindDef, records: StoredRecord[], field: string, measure: Measure): Bucket[] {
  const spec = def.fields[field]
  const link = spec?.type === "link"
  const refs = link ? refsOf(data.root, loadKinds(data.root), records) : {}
  const declared: Json[] = field === "status" ? def.statuses.map((s) => s.id)
    : spec && spec.type !== "link" && spec.enum ? spec.enum : spec?.type === "boolean" ? [false, true] : []
  const titleOf = (value: Json): string => {
    if (value === null || value === "") return "None"
    if (field === "status") return def.statuses.find((s) => s.id === value)?.title ?? choice(String(value))
    if (typeof value === "boolean") return value ? "Yes" : "No"
    if (link) return refs[String(value)]?.title ?? String(value)
    return declared.includes(value) && typeof value === "string" ? choice(value) : String(value)
  }
  const found = new Map<string, { value: Json; records: StoredRecord[] }>()
  for (const record of records) {
    const raw = valueOf(record, field)
    const value = raw === "" ? null : raw
    const id = value === null ? "" : typeof value === "string" ? value : JSON.stringify(value)
    const group = found.get(id) ?? { value, records: [] }
    group.records.push(record)
    found.set(id, group)
  }
  const size = (list: StoredRecord[]) => Number(measured(def, list, measure) ?? -Infinity)
  const rank = (value: Json) => (value === null ? declared.length + 1 : declared.includes(value) ? declared.indexOf(value) : declared.length)
  const sorted = [...found.entries()].sort(([, a], [, b]) =>
    declared.length ? rank(a.value) - rank(b.value) || size(b.records) - size(a.records)
      : Number(a.value === null) - Number(b.value === null) || size(b.records) - size(a.records))
  const buckets: Bucket[] = sorted.map(([id, group]) => ({
    id, title: cut(titleOf(group.value)), records: group.records,
    where: group.value === null ? `record.${field} == null` : `record.${field} == ${JSON.stringify(group.value)}`,
  }))
  if (buckets.length <= GROUPS_MAX) return buckets
  return [...buckets.slice(0, GROUPS_MAX), { id: "__other", title: "Other", records: buckets.slice(GROUPS_MAX).flatMap((b) => b.records) }]
}

export function figures(data: ScreenData, screen: FiguresScreen, report: Report) {
  const kinds = loadKinds(data.root)
  const def = kinds.find((k) => k.name === screen.kind)?.def
  const empty = { type: "figures" as const, total: 0, figures: [] as FigureValue[] }
  if (!def) {
    report.add("kind", `kind "${screen.kind}" is missing or invalid: openflow validate`)
    return { ...empty, kind: { name: screen.kind, title: screen.kind } }
  }
  const kind = { name: def.name, title: def.title ?? def.name }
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

  const wanted = screen.figures.length ? screen.figures : [{ title: kind.title, as: "count" as const }]
  const values = wanted.flatMap((figure, i): FigureValue[] => {
    let records = found.records
    if ("where" in figure && figure.where !== undefined) {
      try {
        records = select(records, { where: figure.where }, [def])
      } catch (error) {
        report.add(`figures.${i}.where`, (error as Error).message)
        return []
      }
    }
    const look = lookOf(def, figure)
    const split = apart(def, records, figure)
    if (!split) return [{ title: figure.title, value: measured(def, records, figure), look }]
    if (split.length === 1) return [{ title: figure.title, value: measured(def, records, figure), look: withUnit(look, split[0]!.unit) }]
    return [{ title: figure.title, value: null, look, amounts: split.map((one) => ({ value: measured(def, one.records, figure), ...(one.unit ? { unit: one.unit } : {}) })) }]
  })
  const out = { ...empty, kind, total: found.total, figures: values }
  if (!screen.by) return out

  const { field } = screen.by
  const every = screen.by.every ?? (isDateField(def, field) ? "month" : undefined)
  const title = field === "title" ? "Record" : field === "created_at" ? "Created" : field === "updated_at" ? "Updated" : fieldTitle(def, field)
  // Bars of unlike units cannot be compared, so the first unit is drawn and the others are counted.
  const [main, ...others] = apart(def, found.records, screen.measure) ?? []
  const left = new Set(others.flatMap((one) => one.records))
  const drawn = found.records.filter((record) => !left.has(record))
  const spec = screen.measure.of === undefined ? undefined : def.fields[screen.measure.of]
  const only = others.length && spec && spec.type !== "link" ? notIn(spec.unit_from!, others.map((one) => one.unit ?? "")) : undefined
  const look = lookOf(def, screen.measure)
  const split = every ? periods(def, drawn, field, every) : { buckets: categories(data, def, drawn, field, screen.measure), undated: 0, earlier: 0 }
  const groups: FigureGroup[] = split.buckets.map((bucket) => {
    const value = measured(def, bucket.records, screen.measure)
    const where = bucket.where === undefined ? undefined : both(screen.where, bucket.where, only)
    return { id: bucket.id, title: bucket.title, value: typeof value === "number" ? value : null, count: bucket.records.length, ...(where ? { where } : {}) }
  })
  return {
    ...out, groups,
    by: { title, ...(every ? { every } : {}), ...(split.undated ? { undated: split.undated } : {}), ...(split.earlier ? { earlier: split.earlier } : {}), ...(others.length ? { others: others.map((one) => ({ ...(one.unit ? { unit: one.unit } : {}), count: one.records.length })) } : {}) },
    measure: { title: measureTitle(def, screen.measure), look: main ? withUnit(look, main.unit) : look },
  }
}
