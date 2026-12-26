// `type: records` under `screens:`, checked against the kind it shows.
import { at, didYouMean, ID, type Reader } from "../def/check.ts"
import type { KindDef, LoadedKind, RecordView, Screen } from "../types.ts"
import { RESERVED } from "./fields.ts"
import { whereProblem } from "./query.ts"

export const RECORDS_SCREEN_KEYS = ["kind", "view", "group_by", "date_field", "until", "columns", "where"]
const VIEWS: readonly RecordView[] = ["board", "table", "calendar", "tree"]
/** What a column may name besides a field. */
const SHOWN = RESERVED.filter((name) => !["kind", "body", "fields", "hash"].includes(name))

/** The link a tree hangs on: from a record to one other record of the same kind. */
export const treeFields = (def: KindDef) => Object.entries(def.fields)
  .filter(([, spec]) => spec.type === "link" && spec.kind === def.name && !spec.many).map(([name]) => name)

const isDate = (spec: KindDef["fields"][string]) => "format" in spec && (spec.format === "date" || spec.format === "datetime")

function checkNames(reader: Reader, def: KindDef, screen: Screen & { type: "records" }) {
  const { path, problems } = reader
  const fields = Object.keys(def.fields)
  const known = [...fields, ...SHOWN]
  const unknown = (key: string, name: string, among: string[]) => problems.error(at(path, key), `kind "${def.name}" has no field "${name}"${didYouMean(name, among)}`)
  for (const name of screen.columns ?? []) if (!known.includes(name)) unknown("columns", name, known)
  if (screen.group_by !== undefined && !known.includes(screen.group_by)) unknown("group_by", screen.group_by, known)
  if (screen.date_field !== undefined && !known.includes(screen.date_field)) unknown("date_field", screen.date_field, known)
  if (screen.until !== undefined) {
    const spec = Object.hasOwn(def.fields, screen.until) ? def.fields[screen.until]! : undefined
    const dates = Object.entries(def.fields).flatMap(([name, one]) => (isDate(one) ? [name] : []))
    if (screen.view !== "calendar") problems.error(at(path, "until"), "is for `view: calendar`: it names the date a record lasts to")
    else if (!spec) unknown("until", screen.until, dates)
    else if (!isDate(spec)) problems.error(at(path, "until"), `"${screen.until}" holds no date: name a field with format: date or datetime (${dates.join(", ") || "this kind has none"})`)
  }
  if (screen.where !== undefined) {
    const wrong = whereProblem(screen.where, [def])
    if (wrong) problems.error(at(path, "where"), wrong)
  }
  if (screen.view !== "tree") return
  const links = treeFields(def)
  if (screen.group_by !== undefined) {
    if (known.includes(screen.group_by) && !links.includes(screen.group_by)) problems.error(at(path, "group_by"), `a tree needs a link to a "${def.name}" record: ${links.join(", ") || `add a field { type: link, kind: ${def.name} }`}`)
  } else if (links.length !== 1) {
    problems.error(at(path, "group_by"), links.length ? `name the parent field: ${links.join(" or ")}` : `a tree needs a field { type: link, kind: ${def.name} } that names the parent`)
  }
}

export function parseRecordsScreen(reader: Reader, base: { id: string; title?: string; flows?: string[] }, kinds?: () => LoadedKind[]): Screen | undefined {
  const { path, problems } = reader
  const kind = reader.string("kind")
  if (kind === undefined && reader.get("kind") === undefined) problems.error(at(path, "kind"), "is required")
  const view = reader.get("view") === undefined ? "table" : reader.oneOf("view", VIEWS)
  if (kind === undefined || !ID.test(kind) || !view) {
    if (kind !== undefined && !ID.test(kind)) problems.error(at(path, "kind"), "must be the name of a kind")
    return
  }
  const screen: Screen & { type: "records" } = { ...base, type: "records", kind, view }
  for (const key of ["group_by", "date_field", "until", "where"] as const) {
    const value = reader.string(key)
    if (value !== undefined) screen[key] = value
  }
  const columns = reader.strings("columns")
  if (columns) screen.columns = columns
  if (!kinds) return screen
  const all = kinds()
  const found = all.find((k) => k.name === kind)
  if (!found) problems.error(at(path, "kind"), `unknown kind "${kind}"${didYouMean(kind, all.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
  else if (!found.def) problems.error(at(path, "kind"), `kind "${kind}" is invalid: see openflow validate ${kind}`)
  else checkNames(reader, found.def, screen)
  return screen
}
