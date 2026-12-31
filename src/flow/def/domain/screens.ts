// `screens:` of a flow or of a domain.
import { parseRecordsScreen, RECORDS_SCREEN_KEYS } from "../../records/screen.ts"
import type { BoardColumn, DashboardBlock, Json, LoadedKind, RunStatus, Screen, ScreenType, ValueColumn } from "../../types.ts"
import { at, ID, knownKeys, Problems, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"
import { references } from "../expr-parse.ts"
import { checkExpression, type RefContext } from "../refs.ts"
import { looks } from "../value/look.ts"
import { FIGURES_SCREEN_KEYS, parseFiguresScreen } from "./figures.ts"
import { valueColumns } from "./values.ts"

/** A flow's screens know its inputs and nodes; a domain's span several flows. */
export type ScreenOwner = { kinds?: () => LoadedKind[] } & (
  | { kind: "flow"; refs: RefContext; flowNames?: string[] }
  | { kind: "domain"; flows: string[]; flowNames: string[]; nodes: Set<string> }
)

const TYPES: readonly ScreenType[] = ["graph", "board", "timeline", "table", "needs", "connectors", "metrics", "form", "documents", "calendar", "dashboard", "records", "figures"]
export const STATUSES: readonly RunStatus[] = ["queued", "running", "waiting", "paused", "succeeded", "failed", "cancelled"]
export const SCREEN_KEYS: Record<ScreenType, string[]> = {
  graph: ["flow"], board: ["columns", "card"], timeline: ["days"], table: ["columns"], needs: [], connectors: [], metrics: ["days"],
  form: ["flow", "intro", "submit"], documents: ["value", "name", "format"], calendar: ["date"], dashboard: ["blocks"], records: RECORDS_SCREEN_KEYS, figures: FIGURES_SCREEN_KEYS,
}
const DEFAULT_DAYS = { timeline: 7, metrics: 30 }
const MAX_DAYS = 366
const CARD_MAX = 6
const WIDTHS = ["full", "half", "third"] as const

export const screenTitle = (type: ScreenType): string => ({ graph: "Graph", board: "Board", timeline: "Timeline", table: "Table", needs: "Needs you", connectors: "Connectors", metrics: "Metrics", form: "Form", documents: "Documents", calendar: "Calendar", dashboard: "Dashboard", records: "Records", figures: "Figures" })[type]

function expression(problems: Problems, owner: ScreenOwner, path: string, text: string): void {
  if (owner.kind === "flow") return checkExpression(owner.refs, path, text)
  try {
    for (const ref of references(text)) {
      const root = ref.split(".")[0]
      if (root !== "run" && root !== "nodes" && root !== "inputs") problems.error(path, `unknown name "${root}": a screen sees run, nodes and inputs`)
    }
  } catch (error) {
    problems.error(path, (error as Error).message)
  }
}

function list(problems: Problems, path: string, raw: Json | undefined): [string, Record<string, Json>][] {
  if (!Array.isArray(raw) || !raw.length) {
    problems.error(path, "must be a non-empty list")
    return []
  }
  return raw.flatMap((item, i): [string, Record<string, Json>][] => {
    if (isObject(item)) return [[at(path, i), item]]
    problems.error(at(path, i), "must be a map")
    return []
  })
}

function boardColumns(problems: Problems, owner: ScreenOwner, path: string, raw: Json | undefined): BoardColumn[] {
  if (raw === undefined || (Array.isArray(raw) && !raw.length)) return []
  const seen = new Set<string>()
  return list(problems, path, raw).flatMap(([where, item]): BoardColumn[] => {
    knownKeys(problems, where, item, ["id", "title", "status", "nodes", "when"])
    const reader = new Reader(problems, where, item)
    const id = reader.string("id")
    if (id === undefined || !ID.test(id)) problems.error(at(where, "id"), "is required: [a-z][a-z0-9_-]*")
    else if (id === "other") problems.error(at(where, "id"), '"other" is the column for runs that match none')
    else if (seen.has(id)) problems.error(at(where, "id"), `duplicate column id "${id}"`)
    if (id === undefined) return []
    seen.add(id)
    const column: BoardColumn = { id }
    const title = reader.string("title")
    if (title !== undefined) column.title = title
    const status = reader.strings("status")
    if (status) {
      for (const value of status) if (!STATUSES.includes(value as RunStatus)) problems.error(at(where, "status"), `unknown status "${value}": use ${STATUSES.join(", ")}`)
      column.status = status as RunStatus[]
    }
    const nodes = reader.strings("nodes")
    if (nodes) {
      const known = owner.kind === "flow" ? owner.refs.nodes : owner.nodes
      for (const node of nodes) {
        if (known.has(node)) continue
        if (owner.kind === "flow") problems.error(at(where, "nodes"), `unknown node "${node}"`)
        else problems.warn(at(where, "nodes"), `no flow of this domain has a node "${node}"`)
      }
      column.nodes = nodes
    }
    const when = reader.string("when")
    if (when !== undefined) {
      expression(problems, owner, at(where, "when"), when)
      column.when = when
    }
    return [column]
  })
}

function values(problems: Problems, owner: ScreenOwner, path: string, raw: Json | undefined): ValueColumn[] {
  return valueColumns(problems, path, list(problems, path, raw), (where, text) => expression(problems, owner, where, text))
}

function form(problems: Problems, owner: ScreenOwner, reader: Reader, members: string[] | undefined) {
  const out: { type: "form"; flow?: string; intro?: string; submit?: string } = { type: "form" }
  const flow = reader.string("flow")
  if (flow !== undefined) {
    const known = owner.kind === "domain" ? owner.flows : undefined
    if (known && !known.includes(flow)) problems.error(at(reader.path, "flow"), `"${flow}" is not a flow of this domain`)
    else if (members && !members.includes(flow)) problems.error(at(reader.path, "flow"), `"${flow}" is not among the screen's flows`)
    else if (owner.kind === "flow" && owner.flowNames && !owner.flowNames.includes(flow)) problems.error(at(reader.path, "flow"), `unknown flow "${flow}"`)
    out.flow = flow
  } else if (owner.kind === "domain" && owner.flows.length > 1) {
    problems.error(at(reader.path, "flow"), "is required: the domain has several flows")
  }
  for (const key of ["intro", "submit"] as const) {
    const text = reader.string(key)
    if (text !== undefined) out[key] = text
  }
  return out
}

function documents(problems: Problems, owner: ScreenOwner, reader: Reader) {
  const value = reader.string("value")
  if (value === undefined) problems.error(at(reader.path, "value"), "is required")
  else expression(problems, owner, at(reader.path, "value"), value)
  const out: { type: "documents"; value: string; name?: string; format?: ValueColumn["format"] } = { type: "documents", value: value ?? "" }
  const name = reader.string("name")
  if (name !== undefined) {
    expression(problems, owner, at(reader.path, "name"), name)
    out.name = name
  }
  const { format } = looks(new Reader(problems, reader.path, { format: reader.get("format") ?? null }))
  if (format !== undefined) out.format = format
  return out
}

/** Blocks are checked against the other screens once all are read. */
function blocks(problems: Problems, path: string, raw: Json | undefined): DashboardBlock[] {
  return list(problems, path, raw).flatMap(([where, item]) => {
    knownKeys(problems, where, item, ["screen", "width"])
    const reader = new Reader(problems, where, item)
    const screen = reader.string("screen")
    const width = reader.oneOf("width", WIDTHS) ?? "full"
    if (screen === undefined) problems.error(at(where, "screen"), "is required")
    return screen === undefined ? [] : [{ screen, width }]
  })
}

function screen(problems: Problems, owner: ScreenOwner, path: string, item: Record<string, Json>): Screen | undefined {
  const reader = new Reader(problems, path, item)
  const type = reader.oneOf("type", TYPES)
  if (!type) {
    if (reader.get("type") === undefined) problems.error(at(path, "type"), "is required")
    return undefined
  }
  knownKeys(problems, path, item, ["id", "type", "title", "flows", ...SCREEN_KEYS[type]])
  const id = reader.string("id") ?? type
  if (!ID.test(id)) problems.error(at(path, "id"), `invalid screen id "${id}": use [a-z][a-z0-9_-]*`)
  const base: { id: string; title?: string; flows?: string[] } = { id }
  const title = reader.string("title")
  if (title !== undefined) base.title = title
  const flows = reader.strings("flows")
  if (flows) {
    if (owner.kind === "flow") problems.error(at(path, "flows"), "only the screens of a domain take `flows`")
    else for (const name of flows) if (!owner.flows.includes(name)) problems.error(at(path, "flows"), `"${name}" is not a flow of this domain`)
    base.flows = flows
  }
  if (type === "graph") {
    const flow = reader.string("flow")
    if (flow !== undefined && owner.flowNames && !owner.flowNames.includes(flow)) problems.error(at(path, "flow"), `unknown flow "${flow}"`)
    return flow === undefined ? { ...base, type } : { ...base, type, flow }
  }
  if (type === "board") {
    const columns = boardColumns(problems, owner, at(path, "columns"), reader.get("columns"))
    if (reader.get("card") === undefined) return { ...base, type, columns }
    const card = values(problems, owner, at(path, "card"), reader.get("card"))
    if (card.length > CARD_MAX) problems.error(at(path, "card"), `a card holds at most ${CARD_MAX} values`)
    return { ...base, type, columns, card: card.slice(0, CARD_MAX) }
  }
  if (type === "table") return { ...base, type, columns: values(problems, owner, at(path, "columns"), reader.get("columns")) }
  if (type === "form") return { ...base, ...form(problems, owner, reader, flows) }
  if (type === "documents") return { ...base, ...documents(problems, owner, reader) }
  if (type === "calendar") {
    const date = reader.string("date")
    if (date === undefined) return { ...base, type }
    expression(problems, owner, at(path, "date"), date)
    return { ...base, type, date }
  }
  if (type === "dashboard") return { ...base, type, blocks: blocks(problems, at(path, "blocks"), reader.get("blocks")) }
  if (type === "needs" || type === "connectors") return { ...base, type }
  if (type === "records") return parseRecordsScreen(reader, base, owner.kinds)
  if (type === "figures") return parseFiguresScreen(reader, base, owner.kinds)
  const days = reader.int("days", 1) ?? DEFAULT_DAYS[type]
  if (days > MAX_DAYS) problems.error(at(path, "days"), `must be at most ${MAX_DAYS}`)
  return { ...base, type, days: Math.min(days, MAX_DAYS) }
}

export function parseScreens(problems: Problems, path: string, raw: Json, owner: ScreenOwner): Screen[] {
  const seen = new Set<string>()
  const screens = list(problems, path, raw).flatMap(([where, item]) => {
    const parsed = screen(problems, owner, where, item)
    if (!parsed) return []
    if (seen.has(parsed.id)) problems.error(at(where, "id"), `duplicate screen id "${parsed.id}"`)
    seen.add(parsed.id)
    return [{ where, parsed }]
  })
  for (const { where, parsed } of screens) {
    if (parsed.type !== "dashboard") continue
    parsed.blocks.forEach((block, i) => {
      const target = screens.find((s) => s.parsed.id === block.screen)?.parsed
      const spot = at(at(at(where, "blocks"), i), "screen")
      if (!target) problems.error(spot, `no screen "${block.screen}" here`)
      else if (target.type === "dashboard" || target.type === "form") problems.error(spot, `a dashboard cannot hold a ${target.type}`)
    })
  }
  return screens.map((s) => s.parsed)
}
