// The events of an .ics file, read and written. Times with a zone are turned into an offset with
// Intl, and keep the zone's name. Repeating events are given once, with their rule.
import { isObject } from "../../def/expr-eval.ts"
import type { Json } from "../../types.ts"
import { FileError } from "../paths.ts"
import { instantOf, isZone, wallOfTime, zoneProblem } from "../../time/zone.ts"

const EVENTS_MAX = 5000
const bad = (message: string) => new FileError("invalid_file", message)

export type CalendarEvent = {
  id: string | null
  title: string
  start: string
  end: string | null
  all_day: boolean
  zone?: string
  location?: string
  description?: string
  status?: string
  repeats?: string
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")
const dayText = (at: Date) => `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`
const clockText = (at: Date) => `${dayText(at)}T${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`

/** `wall` is the local clock of the zone written as if it were UTC. Undefined for a zone Intl does not know. */
function inZone(zone: string, wall: number): { at: number; offset: number } | undefined {
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
  } catch { return }
  const offsetAt = (at: number) => {
    const p = Object.fromEntries(format.formatToParts(new Date(at)).map((one) => [one.type, Number(one.value)]))
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at / 1000) * 1000
  }
  // Twice: the offset of the first guess may be the one before a change of daylight saving.
  const offset = offsetAt(wall - offsetAt(wall))
  return { at: wall - offset, offset }
}

const offsetText = (ms: number) => `${ms < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(ms) / 3_600_000))}:${pad(Math.floor(Math.abs(ms) / 60_000) % 60)}`

type Property = { name: string; params: Map<string, string>; value: string }

function property(line: string): Property | undefined {
  const match = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/.exec(line)
  if (!match) return
  const params = new Map([...match[2]!.matchAll(/;([A-Za-z0-9-]+)=("[^"]*"|[^;]*)/g)].map((m) => [m[1]!.toUpperCase(), m[2]!.replace(/^"|"$/g, "")]))
  return { name: match[1]!.toUpperCase(), params, value: match[3]! }
}

const unescape = (text: string) => text.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c))

type Time = { text: string; wall: number; at: number; day: boolean; zone?: string; kind: "utc" | "zone" | "floating" | "day" }

function time(found: Property): Time {
  const match = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(found.value.trim())
  const [, y, m, d, h, min, s, z] = match ?? []
  const wall = match ? Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h ?? 0), Number(min ?? 0), Number(s ?? 0)) : NaN
  if (!match || dayText(new Date(wall)) !== `${y}-${m}-${d}`) throw bad(`${found.name} is not a date or time: ${found.value.slice(0, 40)}`)
  const at = new Date(wall)
  if (h === undefined) return { text: dayText(at), wall, at: wall, day: true, kind: "day" }
  if (z) return { text: `${clockText(at)}Z`, wall, at: wall, day: false, kind: "utc" }
  // A leading slash marks a globally unique name, which is usually the Intl one.
  const zone = found.params.get("TZID")?.replace(/^\//, "")
  const offset = zone === undefined ? undefined : inZone(zone, wall)
  if (offset) return { text: `${clockText(at)}${offsetText(offset.offset)}`, wall, at: offset.at, day: false, zone, kind: "zone" }
  return { text: clockText(at), wall, at: wall, day: false, ...(zone === undefined ? {} : { zone }), kind: "floating" }
}

/** `P1DT2H30M` in milliseconds. */
function duration(value: string): number {
  const match = /^\+?P(?:(\d{1,5})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,6})S)?)?$/.exec(value.trim())
  if (!match) throw bad(`DURATION is not a duration: ${value.slice(0, 40)}`)
  const [w, d, h, m, s] = match.slice(1).map((part) => Number(part ?? 0))
  return ((w! * 7 + d!) * 86_400 + h! * 3600 + m! * 60 + s!) * 1000
}

function event(found: Map<string, Property>): CalendarEvent {
  const text = (name: string) => (found.has(name) ? unescape(found.get(name)!.value) : undefined)
  const first = found.get("DTSTART")
  if (!first) throw bad(`an event ${text("SUMMARY") ? `"${text("SUMMARY")!.slice(0, 40)}" ` : ""}has no DTSTART`)
  const start = time(first)
  const last = found.get("DTEND")
  let end = last ? time(last) : undefined
  const span = found.get("DURATION")
  if (!end && span) {
    const at = new Date(start.wall + duration(span.value))
    if (Number.isNaN(at.getTime())) throw bad("DURATION is too long")
    const value = (start.day ? dayText(at) : clockText(at)).replace(/[-:]/g, "") + (start.kind === "utc" ? "Z" : "")
    end = time({ name: "DURATION", params: first.params, value })
  }
  // The end of whole days is the first day after them in the file, and the last day here.
  const until = !end ? null : start.day && end.day ? dayText(new Date(Math.max(start.wall, end.wall - 86_400_000))) : end.text
  const optional = { zone: start.zone, location: text("LOCATION"), description: text("DESCRIPTION"), status: text("STATUS")?.toLowerCase(), repeats: found.get("RRULE")?.value }
  return {
    id: text("UID") ?? null, title: text("SUMMARY") ?? "", start: start.text, end: until, all_day: start.day,
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined && value !== "")),
  }
}

export function readIcs(source: string): CalendarEvent[] {
  const lines = source.replace(/^\ufeff/, "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/)
  if (!lines.some((line) => line.trim().toUpperCase() === "BEGIN:VCALENDAR")) throw bad("this is not a calendar: it has no BEGIN:VCALENDAR line")
  const events: CalendarEvent[] = []
  let current: Map<string, Property> | undefined
  let inner = 0
  for (const line of lines) {
    const found = property(line)
    if (!found) continue
    const value = found.value.trim().toUpperCase()
    if (found.name === "BEGIN") {
      if (current) inner++
      else if (value === "VEVENT") current = new Map()
    } else if (found.name === "END") {
      if (inner) inner--
      else if (current && value === "VEVENT") {
        events.push(event(current))
        current = undefined
        if (events.length > EVENTS_MAX) throw new FileError("too_large", `the calendar has more than ${EVENTS_MAX} events`)
      }
    } else if (current && !inner) current.set(found.name, found)
  }
  return events
}

const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n|\r/g, "\\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")

/** Lines of at most 75 bytes, the next ones beginning with a space, never inside a character. */
function fold(line: string): string {
  let out = ""
  let size = 0
  for (const char of line) {
    const bytes = Buffer.byteLength(char)
    if (size + bytes > 75) {
      out += "\r\n "
      size = 1
    }
    out += char
    size += bytes
  }
  return out
}

const INPUT = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/

/** A `DTSTART` or `DTEND` value: a day, a floating time, or UTC when an offset or a zone says which moment. */
function stamp(value: Json, name: string, zone: string | undefined): { day: boolean; text: string; wall: number } {
  const match = typeof value === "string" ? INPUT.exec(value.trim()) : null
  const [, y, m, d, h, min, s, offset] = match ?? []
  let at = match ? Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h ?? 0), Number(min ?? 0), Number(s ?? 0)) : NaN
  if (!match || dayText(new Date(at)) !== `${y}-${m}-${d}`) throw bad(`\`${name}\` of an event is not a date or time: ${JSON.stringify(value)?.slice(0, 40)}. Write 2026-03-05 or 2026-03-05T09:00`)
  const compact = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")
  if (h === undefined) return { day: true, text: compact(at).slice(0, 8), wall: at }
  if (offset) {
    at -= offset === "Z" ? 0 : (offset.startsWith("-") ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2))) * 60_000
    return { day: false, text: `${compact(at)}Z`, wall: at }
  }
  if (zone === undefined) return { day: false, text: compact(at), wall: at }
  if (!isZone(zone)) throw bad(zoneProblem(zone))
  const moment = instantOf(wallOfTime(at), zone).getTime()
  return { day: false, text: `${compact(moment)}Z`, wall: moment }
}

const EVENT_KEYS = ["id", "title", "start", "end", "all_day", "zone", "location", "description", "status", "repeats"]

export function writeIcs(content: Json, now = new Date(), name?: string): string {
  if (!Array.isArray(content)) throw bad("`content` of an .ics file must be a list of events: {id, title, start, end, all_day, location, description}")
  if (content.length > EVENTS_MAX) throw new FileError("too_large", `a calendar takes at most ${EVENTS_MAX} events`)
  const created = now.toISOString().slice(0, 19).replace(/[-:]/g, "")
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OpenFlow//EN", "CALSCALE:GREGORIAN", ...(name ? [`X-WR-CALNAME:${escape(name)}`] : [])]
  content.forEach((one, i) => {
    if (!isObject(one)) throw bad(`event ${i + 1} is not a map`)
    const extra = Object.keys(one).find((key) => !EVENT_KEYS.includes(key))
    if (extra !== undefined) throw bad(`event ${i + 1} has "${extra}": an event has ${EVENT_KEYS.join(", ")}`)
    const given = (key: string) => (one[key] === undefined || one[key] === null || one[key] === "" ? undefined : String(one[key]))
    for (const key of ["id", "title", "start"]) if (given(key) === undefined) throw bad(`event ${i + 1} needs \`${key}\``)
    const zone = given("zone")
    const wholeDay = one.all_day === true
    const read = (key: string) => {
      const value = wholeDay && typeof one[key] === "string" ? (one[key] as string).slice(0, 10) : one[key]!
      return stamp(value, key, zone)
    }
    const start = read("start")
    const end = given("end") === undefined ? undefined : read("end")
    if (end && (end.day !== start.day || end.wall < start.wall)) throw bad(`event ${i + 1}: \`end\` must be of the same sort as \`start\`, and not before it`)
    const value = (key: string, at: { day: boolean; text: string }) => `${key}${at.day ? ";VALUE=DATE" : ""}:${at.text}`
    lines.push("BEGIN:VEVENT", `UID:${escape(given("id")!)}`, `DTSTAMP:${created}Z`, value("DTSTART", start))
    if (start.day) lines.push(value("DTEND", { day: true, text: new Date((end?.wall ?? start.wall) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "") }))
    else if (end) lines.push(value("DTEND", end))
    lines.push(`SUMMARY:${escape(given("title")!)}`)
    for (const [key, field] of [["LOCATION", "location"], ["DESCRIPTION", "description"]] as const) if (given(field) !== undefined) lines.push(`${key}:${escape(given(field)!)}`)
    if (given("status") !== undefined) lines.push(`STATUS:${escape(given("status")!.toUpperCase())}`)
    const rule = given("repeats")
    if (rule !== undefined) {
      if (!/^[A-Za-z0-9=;,+:-]+$/.test(rule)) throw bad(`event ${i + 1}: \`repeats\` is a rule such as FREQ=WEEKLY;COUNT=4`)
      lines.push(`RRULE:${rule}`)
    }
    lines.push("END:VEVENT")
  })
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n"
}
