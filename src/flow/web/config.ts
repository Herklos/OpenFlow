// GET and POST /api/flow/config: the parts of config.yaml the page may change. A command is never taken from
// the page, comments stay, and what is saved passes the checks of reading the file.
import { join } from "node:path"
import { isMap, isSeq, type Document, type YAMLMap, type YAMLSeq } from "yaml"
import { edit, ensureMap, root as top } from "../../../apps/openflow/src/edit/model/doc.ts"
import { checkConfig, loadConfig } from "../def/config.ts"
import { knowledgeFiles } from "../knowledge/config.ts"
import { isObject } from "../def/expr-eval.ts"
import type { WorkCalendar } from "../calendar/work.ts"
import { machineZone } from "../time/zone.ts"
import type { Json } from "../types.ts"
import type { ConfigPayload, DigestEntry } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"
import { current, digest, replace } from "./writes.ts"

const SHAPE = "Send {base, independence?, quiet?, timezone?, notify?: [{on, at, url}], knowledge?: {name: source}, calendar?: {days, holidays, hours}}, as GET /api/flow/config gives them."
const pathOf = (root: string) => join(root, ".flows", "config.yaml")
const bad = (message: string) => new HttpError(400, "invalid_body", message)

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

function calendarShown(calendar: WorkCalendar | undefined): ConfigPayload["calendar"] {
  if (!calendar) return null
  return { days: calendar.days.map((day) => DAYS[day]!), holidays: calendar.holidays, hours: calendar.hours ? calendar.hours.map(clock).join("-") : null }
}

export function configPayload(root: string): ConfigPayload {
  const { config, problems } = loadConfig(root)
  const source = current(root, pathOf(root), "")
  const inline = checkConfig(source ?? "").config.knowledge ?? {}
  return {
    base: source === undefined ? "" : digest(source),
    independence: config.independence ?? "maker",
    quiet: config.quiet ?? null,
    notify: (config.notify ?? []).filter((n) => n.on.includes("digest")).map((n): DigestEntry => ({ on: n.on, at: n.at!, ...("url" in n ? { url: n.url } : { command: true }) })),
    knowledge: config.knowledge ?? {},
    knowledge_files: Object.keys(knowledgeFiles(root, inline).sources),
    converters: config.converters ?? {},
    calendar: calendarShown(config.calendar),
    timezone: config.timezone ?? machineZone(),
    timezone_machine: config.timezone === undefined,
    problems,
  }
}

type Wanted = { on: string[]; at: string; url: string }

function wantedEntries(value: unknown): Wanted[] {
  if (!Array.isArray(value)) throw bad(SHAPE)
  return value.map((entry) => {
    if (!isObject(entry)) throw bad(SHAPE)
    if (entry.command !== undefined) throw new HttpError(422, "command_refused", "A command is written in .flows/config.yaml by hand, not from the page. Send entries with a url.")
    const other = Object.keys(entry).find((key) => !["on", "at", "url"].includes(key))
    if (other) throw bad(`A digest entry takes on, at and url, not "${other}".`)
    const { on, at, url } = entry
    if (!Array.isArray(on) || !on.includes("digest") || typeof at !== "string" || typeof url !== "string") throw bad('Each entry needs `on` with "digest", `at` and `url`.')
    return { on: on as string[], at, url }
  })
}

const read = (node: unknown): Json => (node && typeof (node as { toJSON?: unknown }).toJSON === "function" ? (node as { toJSON: () => Json }).toJSON() : (node as Json))

/** Only digest entries with a url are the page's: commands and the other notices stay as they are written. */
function setDigests(doc: Document, wanted: Wanted[]) {
  const found = top(doc).get("notify", true)
  const list = (isSeq(found) ? found : doc.createNode([])) as YAMLSeq
  const left = [...wanted]
  list.items = list.items.filter((item) => {
    if (!isMap(item) || !item.has("url") || !(read(item.get("on", true)) as string[] | undefined)?.includes("digest")) return true
    const at = left.findIndex((entry) => entry.url === item.get("url"))
    if (at < 0) return false
    const [entry] = left.splice(at, 1) as [Wanted]
    if (JSON.stringify(read(item.get("on", true))) !== JSON.stringify(entry.on)) item.set("on", doc.createNode(entry.on, { flow: true }))
    if (item.get("at") !== entry.at) item.set("at", entry.at)
    return true
  })
  for (const entry of left) {
    const made = doc.createNode(entry) as YAMLMap
    made.set("on", doc.createNode(entry.on, { flow: true }))
    list.add(made)
  }
  if (!list.items.length) return void top(doc).delete("notify")
  list.flow = false
  if (!isSeq(found)) top(doc).set(doc.createNode("notify"), list)
}

/** A source in a file of its own is not copied into config.yaml, where it would win over that file. */
function setKnowledge(doc: Document, root: string, given: Record<string, Json>) {
  const files = knowledgeFiles(root, {}).sources
  const inline = read(top(doc).get("knowledge", true))
  const own = (name: string) => isObject(inline) && Object.hasOwn(inline, name)
  const wanted = Object.fromEntries(Object.entries(given).filter(([name, source]) => own(name) || JSON.stringify(files[name]) !== JSON.stringify(source)))
  if (!Object.keys(wanted).length) return void top(doc).delete("knowledge")
  const map = ensureMap(doc, top(doc), "knowledge")
  for (const name of map.items.map((pair) => String(pair.key))) if (!Object.hasOwn(wanted, name)) map.delete(name)
  for (const [name, source] of Object.entries(wanted)) {
    if (JSON.stringify(read(map.get(name, true))) !== JSON.stringify(source)) map.set(map.has(name) ? name : doc.createNode(name), doc.createNode(source))
  }
}

/** Keys that did not change keep their comments and the way they are written. */
function setCalendar(doc: Document, given: Record<string, unknown> | null) {
  if (given === null) return void top(doc).delete("calendar")
  const map = ensureMap(doc, top(doc), "calendar")
  for (const name of ["days", "holidays", "hours"]) {
    const value = given[name]
    if (value === undefined || value === null || (Array.isArray(value) && !value.length && name === "holidays")) map.delete(name)
    else if (JSON.stringify(read(map.get(name, true))) !== JSON.stringify(value)) map.set(map.has(name) ? name : doc.createNode(name), doc.createNode(value, { flow: true }))
  }
}

function setText(doc: Document, key: string, value: string | null | undefined) {
  if (value === null) top(doc).delete(key)
  else if (value !== undefined && top(doc).get(key) !== value) top(doc).set(top(doc).has(key) ? key : doc.createNode(key), value)
}

export function saveConfig(root: string, body: Record<string, unknown>): Reply {
  const { base, independence, quiet, timezone, notify, knowledge, calendar, ...rest } = body
  if ("converters" in rest) throw new HttpError(422, "command_refused", "A converter is a command: write it in .flows/config.yaml by hand, not from the page.")
  if (typeof base !== "string" || Object.keys(rest).length) throw bad(SHAPE)
  if (independence !== undefined && independence !== "maker" && independence !== "model") throw bad('`independence` is "maker" or "model".')
  if (quiet !== undefined && quiet !== null && typeof quiet !== "string") throw bad('`quiet` is two times of day, such as "22:00-07:00", or null.')
  if (timezone !== undefined && timezone !== null && typeof timezone !== "string") throw bad('`timezone` is the name of a zone, such as "Europe/Paris", or null.')
  if (knowledge !== undefined && !isObject(knowledge)) throw bad(SHAPE)
  if (calendar !== undefined && calendar !== null && !(isObject(calendar) && Object.keys(calendar).every((key) => ["days", "holidays", "hours"].includes(key)))) throw bad(SHAPE)
  const digests = notify === undefined ? undefined : wantedEntries(notify)
  const path = pathOf(root)
  const source = current(root, path, "")
  if ((source === undefined ? "" : digest(source)) !== base) {
    throw new HttpError(409, "config_changed", ".flows/config.yaml changed since you loaded it.", { next: "Load the new version, then save again." })
  }
  let next: string
  try {
    next = edit(source ?? "", (doc) => {
      // The default is not written where nothing was.
      if (independence !== "maker" || top(doc).has("independence")) setText(doc, "independence", independence as string | undefined)
      setText(doc, "quiet", quiet as string | null | undefined)
      setText(doc, "timezone", timezone as string | null | undefined)
      if (digests) setDigests(doc, digests)
      if (calendar !== undefined) setCalendar(doc, calendar as Record<string, unknown> | null)
      if (knowledge !== undefined) setKnowledge(doc, root, knowledge as Record<string, Json>)
    })
  } catch (e) {
    throw new HttpError(422, "invalid_config", `.flows/config.yaml: ${(e as Error).message} Fix it first.`)
  }
  const errors = (text: string) => checkConfig(text).problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`)
  const before = errors(source ?? "")
  const added = errors(next).filter((e) => !before.includes(e))
  if (added.length) throw new HttpError(422, "invalid_config", `Not saved, the config would not load: ${added.join("; ")}`)
  if (next !== (source ?? "")) replace(path, "config", next)
  return ok(configPayload(root))
}
