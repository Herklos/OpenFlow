// The domain file as the editor changes it. Every change edits the YAML text, so comments and unknown keys stay.
import { isMap, isSeq, stringify, YAMLSeq, type Document } from "yaml"
import type { Format, RunStatus, ScreenType } from "../../../../src/flow/types.ts"
import { edit, isRaw, read, root, type Plain, type Raw } from "../edit/model/doc.ts"
import { setField, type Path } from "../edit/model/fields.ts"

export type { Path, Plain, Raw }

export const SCREENS: { type: ScreenType; name: string; hint: string }[] = [
  { type: "board", name: "Board", hint: "A column per stage, a card per run" },
  { type: "graph", name: "Graph", hint: "The flows and how they call each other" },
  { type: "needs", name: "Needs you", hint: "What waits for a person" },
  { type: "table", name: "Table", hint: "A row per run, your own columns" },
  { type: "timeline", name: "Timeline", hint: "Runs on a time axis" },
  { type: "records", name: "Records", hint: "Invoices, tickets and such: board, table, calendar or tree" },
  { type: "figures", name: "Figures", hint: "Sums and counts over records, by group or month" },
  { type: "calendar", name: "Calendar", hint: "Runs by day, and what is scheduled" },
  { type: "documents", name: "Documents", hint: "What runs wrote, read as pages" },
  { type: "form", name: "Form", hint: "A page to start a flow from" },
  { type: "dashboard", name: "Dashboard", hint: "Other screens side by side" },
  { type: "metrics", name: "Metrics", hint: "Success, duration and cost" },
  { type: "connectors", name: "Connectors", hint: "What the flows touch" },
]
export const screenName = (type: unknown): string => SCREENS.find((s) => s.type === type)?.name ?? (typeof type === "string" ? type : "Screen")

/** The keys each type takes besides id, type, title and flows. */
export const KEYS: Record<ScreenType, string[]> = {
  graph: ["flow"], board: ["columns", "card"], timeline: ["days"], table: ["columns"], needs: [], connectors: [], metrics: ["days"],
  form: ["flow", "intro", "submit"], documents: ["value", "name", "format"], calendar: ["date"], dashboard: ["blocks"], records: ["kind", "view", "group_by", "date_field", "columns", "where"],
  figures: ["kind", "where", "figures", "by", "measure"],
}
export const COMMON = ["id", "type", "title", "flows"]
export const STATUSES: RunStatus[] = ["queued", "running", "waiting", "paused", "succeeded", "failed", "cancelled"]
export const FORMATS: Format[] = ["multiline", "markdown", "code", "diff", "date", "datetime", "duration", "email", "url", "money", "percent", "list"]
export const WIDTHS = [{ value: "full", label: "Full width" }, { value: "half", label: "Half" }, { value: "third", label: "A third" }]

export const freeName = (taken: string[], base: string): string => {
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}`
  return name
}

/** What a domain without `screens:` shows. */
const defaults = (): Raw[] => [{ id: "board", type: "board" }, { id: "graph", type: "graph" }, { id: "needs", type: "needs" }, { id: "connectors", type: "connectors" }]

export const readDomain = read
const raws = (value: unknown): Raw[] => (Array.isArray(value) ? value.map((item) => (isRaw(item) ? item : {})) : [])
export const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : typeof value === "string" ? [value] : [])
export const screensOf = (data: Raw): Raw[] => (data.screens === undefined ? defaults() : raws(data.screens))
export const itemsOf = raws
export const idOf = (screen: Raw): string => (typeof screen.id === "string" ? screen.id : typeof screen.type === "string" ? screen.type : "")

export function valueAt(data: Raw, path: Path): Plain | undefined {
  return path.reduce<Plain | undefined>((value, key) => (Array.isArray(value) ? value[Number(key)] : isRaw(value) ? value[key] : undefined), data)
}

/** Writes the default screens into a file that has none, so one of them can be changed. */
function written(source: string): string {
  return read(source)?.screens === undefined ? setField(source, { kind: "flow" }, ["screens"], defaults()) : source
}

export function set(source: string, path: Path, value: Plain | undefined): string {
  return setField(path[0] === "screens" ? written(source) : source, { kind: "flow" }, path, value)
}

function seqAt(doc: Document, path: Path, make: boolean): YAMLSeq | undefined {
  let at: unknown = root(doc)
  for (const [i, key] of path.entries()) {
    const found: unknown = isMap(at) ? at.get(String(key), true) : isSeq(at) ? at.items[Number(key)] : undefined
    if (i === path.length - 1) {
      if (isSeq(found)) {
        if (!found.items.length) found.flow = false
        return found
      }
      if (!make || !isMap(at)) return undefined
      const made = new YAMLSeq()
      made.flow = false
      at.set(doc.createNode(String(key)), made)
      return made
    }
    at = found
  }
  return undefined
}

const onSeq = (source: string, path: Path, make: boolean, change: (seq: YAMLSeq, doc: Document) => void): string =>
  edit(path[0] === "screens" ? written(source) : source, (doc) => {
    const seq = seqAt(doc, path, make)
    if (seq) change(seq, doc)
  })

export function append(source: string, path: Path, value: Plain): string {
  return onSeq(source, path, true, (seq, doc) => {
    const node = doc.createNode(value) as { flow?: boolean }
    node.flow = JSON.stringify(value).length < 90
    seq.add(node)
  })
}

export function remove(source: string, path: Path, index: number): string {
  return onSeq(source, path, false, (seq) => { seq.items.splice(index, 1) })
}

export function move(source: string, path: Path, from: number, to: number): string {
  return onSeq(source, path, false, (seq) => {
    if (from === to || from < 0 || to < 0 || from >= seq.items.length || to >= seq.items.length) return
    seq.items.splice(to, 0, ...seq.items.splice(from, 1))
  })
}

export function newScreen(type: ScreenType, data: Raw): Raw {
  const screens = screensOf(data)
  const members = listOf(data.flows)
  const id = freeName(screens.map(idOf), type)
  const screen: Raw = { id, type }
  if (type === "table") screen.columns = [{ title: "Flow", value: "run.flow" }]
  if (type === "timeline") screen.days = 7
  if (type === "metrics") screen.days = 30
  if (type === "form" && members.length > 1) screen.flow = members[0]!
  if (type === "dashboard") screen.blocks = blockChoices(screens, "").slice(0, 2).map((s) => ({ screen: idOf(s), width: "half" }))
  return screen
}

/** The screens a dashboard may hold: not itself, no dashboard and no form. */
export const blockChoices = (screens: Raw[], own: string): Raw[] => screens.filter((s) => idOf(s) !== own && s.type !== "dashboard" && s.type !== "form")

export const addScreen = (source: string, type: ScreenType): string => append(source, ["screens"], newScreen(type, read(source) ?? {}))

/** A screen's id is what dashboards name it by, so they follow a rename. */
export function renameScreen(source: string, index: number, to: string): string {
  const data = read(source)
  if (!data) return source
  const screens = screensOf(data)
  const from = idOf(screens[index] ?? {})
  if (!to || to === from || screens.some((s) => idOf(s) === to)) return source
  let next = set(source, ["screens", index, "id"], to)
  screens.forEach((screen, i) => raws(screen.blocks).forEach((block, j) => { if (block.screen === from) next = set(next, ["screens", i, "blocks", j, "screen"], to) }))
  return next
}

/** The domain's flows. A screen that names a flow that left loses that name. */
export function setFlows(source: string, flows: string[]): string {
  let next = set(source, ["flows"], flows)
  const data = read(source)
  if (data?.screens !== undefined) screensOf(data).forEach((screen, i) => {
    const own = listOf(screen.flows)
    const kept = own.filter((f) => flows.includes(f))
    if (kept.length !== own.length) next = set(next, ["screens", i, "flows"], kept)
  })
  return next
}

export function newDomain(title: string, flows: string[]): string {
  const screens = [
    { id: "board", type: "board", title: "Board" },
    { id: "needs", type: "needs", title: "Needs you" },
    { id: "graph", type: "graph", title: "Map" },
    { id: "metrics", type: "metrics", title: "Metrics", days: 30 },
    { id: "connectors", type: "connectors", title: "Connectors" },
  ]
  return stringify({ version: 1, title, flows, screens }, { lineWidth: 0 })
}
