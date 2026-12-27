// The dates of a domain's records as a calendar. Titles and dates only: who reads it holds a key, not the page.
import { loadConfig, loadFlows } from "../def/index.ts"
import { addDays, daysBetween, parseWhen, timeText } from "../def/functions/dates.ts"
import { inZone } from "../time/zone.ts"
import { dayPart, occurrences } from "./repeat.ts"
import { titleIsPersonal } from "../privacy/fields.ts"
import { loadDomains } from "../def/domain/load.ts"
import { writeIcs } from "../files/calendar/ics.ts"
import { queryRecords } from "../records/list.ts"
import { loadKinds } from "../records/kinds.ts"
import type { DomainDef, Json, KindDef, LoadedFlow } from "../types.ts"

const EVENTS_MAX = 5000
/** The 400 days a repeating record is written for: some behind, a year ahead. */
const PAST_DAYS = 34
const AHEAD_DAYS = 365

type Source = { kind: string; field: string; until?: string; where?: string; open: boolean }

/** `personal` marks a field whose values stay inside the project. */
const personal = (def: KindDef, field: string) => (def.fields[field] as { personal?: boolean } | undefined)?.personal === true

/** What the calendar screens of the records show, and every `deadline` of a kind the domain works with. */
function sources(flows: LoadedFlow[], screens: { type: string; kind?: string; view?: string; date_field?: string; until?: string; where?: string }[], kinds: KindDef[]): Source[] {
  const used = new Set<string>(screens.flatMap((screen) => screen.kind ?? []))
  for (const flow of flows) {
    for (const node of flow.def?.nodes ?? []) if (node.type === "record") used.add(node.kind)
    for (const spec of Object.values(flow.def?.inputs ?? {})) if (spec.kind) used.add(spec.kind)
  }
  const out = new Map<string, Source>()
  for (const screen of screens) {
    if (screen.type !== "records" || screen.view !== "calendar" || !screen.date_field) continue
    // A screen may filter by an input of a page, which a calendar has none of.
    const where = screen.where !== undefined && /\binputs\b/.test(screen.where) ? undefined : screen.where
    out.set(JSON.stringify([screen.kind, screen.date_field, screen.until, where]), { kind: screen.kind!, field: screen.date_field, until: screen.until, where, open: false })
  }
  for (const def of kinds) {
    if (!used.has(def.name)) continue
    for (const [field, spec] of Object.entries(def.fields)) {
      if ("deadline" in spec && spec.deadline) out.set(JSON.stringify([def.name, field]), { kind: def.name, field, open: true })
    }
  }
  return [...out.values()]
}

/** Undefined when there is no such domain. */
export function domainCalendar(root: string, name: string, now = new Date()): string | undefined {
  const { config } = loadConfig(root)
  const flows = loadFlows(root, config)
  const domain = loadDomains(root, flows).find((one) => one.name === name)?.def
  if (!domain) return
  const zone = domain.timezone ?? config.timezone
  return inZone(zone, () => written(root, domain, flows, zone, now))
}

/** The same time of day `days` later, written like `value`. */
const moved = (value: string, days: number): string => {
  const at = addDays(parseWhen(value)!, days)
  return /(Z|[+-]\d\d:?\d\d)$/.test(value) ? at : at.slice(0, value.length > 10 ? 16 : 10)
}

function written(root: string, domain: DomainDef, flows: LoadedFlow[], zone: string | undefined, now: Date): string {
  const today = parseWhen(dayPart(timeText(now, zone)), zone)!
  const range = { from: addDays(today, -PAST_DAYS), to: addDays(today, AHEAD_DAYS) }
  const members = flows.filter((flow) => domain.flows.includes(flow.name))
  const screens = [...domain.screens, ...members.flatMap((flow) => flow.def?.screens ?? [])]
  const loaded = loadKinds(root)
  const defs = loaded.flatMap((kind) => (kind.def ? [kind.def] : []))
  const events = new Map<string, Json>()
  for (const source of sources(members, screens as never, defs)) {
    const def = defs.find((one) => one.name === source.kind)
    if (!def || personal(def, source.field)) continue
    const done = new Set(def.statuses.filter((status) => status.done).map((status) => status.id))
    const dated = Object.values(def.fields).filter((spec) => "format" in spec && (spec.format === "date" || spec.format === "datetime")).length
    let records
    try { records = queryRecords(root, loaded, { kind: def.name, where: source.where }).records } catch { continue }
    for (const record of records) {
      const value = source.field === "created_at" || source.field === "updated_at" ? record[source.field] : record.fields[source.field]
      if (record.broken || (source.open && done.has(record.status)) || typeof value !== "string" || !value) continue
      const label = (def.fields[source.field] as { title?: string } | undefined)?.title ?? source.field
      const title = titleIsPersonal(def) || !record.title ? record.id : record.title
      const last = source.until === undefined || personal(def, source.until) ? undefined : record.fields[source.until]
      const id = `${record.id}-${source.field}`
      const repeat = def.repeat?.from === source.field && ![def.repeat.every, def.repeat.until].some((one) => one !== undefined && personal(def, one)) ? def.repeat : undefined
      let dates: { id: string; start: string; end?: string }[] = [{ id, start: value, ...(typeof last === "string" && last >= value ? { end: last } : {}) }]
      if (repeat) {
        try {
          // A span keeps its length on every date; the series' own last day is no span.
          const [first, end] = [value, source.until === repeat.until ? undefined : dates[0]!.end]
          dates = occurrences(repeat, record.fields, range.from, range.to, zone).map((start) => ({
            id: `${id}-${dayPart(start)}`, start,
            ...(end === undefined ? {} : { end: moved(end, daysBetween(parseWhen(dayPart(first))!, parseWhen(dayPart(start))!)) }),
          }))
        } catch { /* a value nobody can read: the first date only; `records check` names it */ }
      }
      for (const one of dates) {
        const uid = `${one.id}@openflow`
        // The same date as a deadline must not take away the end a screen gave.
        if (events.has(uid) && one.end === undefined) continue
        const event = { ...one, id: uid, title: dated > 1 ? `${title} (${label})` : title, ...(zone ? { zone } : {}) }
        // A value nobody checked, such as a hand-edited file, leaves out its own event only, or only its end.
        const good = [event, { ...event, end: undefined }].find((tried) => {
          try { return !!writeIcs([JSON.parse(JSON.stringify(tried))], now) } catch { return false }
        })
        if (good) events.set(uid, JSON.parse(JSON.stringify(good)) as Json)
      }
    }
  }
  return writeIcs([...events.values()].slice(0, EVENTS_MAX), now, domain.title ?? domain.name)
}
