// `domains`, `domain` and `board`: the screens of .flows/domains/ and of the flows, in a terminal.
import { usd } from "../limits/price.ts"
import { loadDomains, loadFlows } from "../def/index.ts"
import { readLock } from "../packs/lock.ts"
import { domainDetail, domainSummary, flowScreens, ownerOf, resolveScreen, screenData, type Owner, type ScreenData } from "../screens/index.ts"
import type { Screen } from "../types.ts"
import type { RunCounts, ScreenCard, ScreenPayload } from "../web/contract.ts"
import { createRunIndex } from "../web/runs.ts"
import { renderFigures } from "./figures.ts"
import { CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "./common.ts"

const CARDS_SHOWN = 10
const MIN_WIDTH = 24

type Board = Extract<ScreenPayload, { type: "board" }>

function dataOf(context: Context): ScreenData {
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const flows = loadFlows(root, config)
  return screenData({ root, config, flows, domains: loadDomains(root, flows), runs: createRunIndex(root).list() })
}

const runsText = (runs: RunCounts) => `${runs.total} run${runs.total === 1 ? "" : "s"}${runs.active ? `, ${runs.active} active` : ""}${runs.waiting ? `, ${runs.waiting} need you` : ""}`

export const domains: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 0, USAGE.domains)
  const data = dataOf(context)
  const found = data.domains.map((domain) => domainSummary(data, domain))
  if (args.flag("json")) context.out(JSON.stringify({ domains: found }))
  else if (!found.length) context.out("no domains in .flows/domains/")
  else {
    for (const d of found) {
      context.out(`${d.name.padEnd(16)} ${d.valid ? `${runsText(d.runs)}  ${oneLine(d.title ?? "", 60)}` : "invalid: see openflow validate"}`.trimEnd())
      if (d.valid) context.out(`  ${d.flows.join(", ")}`)
    }
  }
  return 0
}

/** By name, else by title, else by the pack that brought it. */
function findDomain(root: string, data: ScreenData, asked: string) {
  const byName = data.domains.find((d) => d.name === asked)
  if (byName) return byName
  const wanted = asked.trim().toLowerCase()
  let found = data.domains.filter((d) => d.def?.title?.toLowerCase() === wanted)
  if (!found.length) {
    const files = readLock(root).get(wanted)?.files ?? {}
    found = data.domains.filter((d) => Object.hasOwn(files, `domains/${d.name}.yaml`))
  }
  if (found.length === 1) return found[0]!
  throw new CliError(found.length ? `"${asked}" is several domains: ${found.map((d) => d.name).join(", ")}` : `no domain ${asked}: see openflow domains`)
}

export const domain: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 1, 1, USAGE.domain)
  const data = dataOf(context)
  const found = findDomain(projectRoot(context.cwd), data, args.args[0]!)
  if (!found.def) throw new CliError(`${found.name} is invalid: openflow validate ${found.name}`)
  const detail = domainDetail(data, found)
  if (args.flag("json")) {
    context.out(JSON.stringify(detail))
    return 0
  }
  const d = detail.domain
  context.out(`${d.name}${d.title ? `: ${oneLine(d.title)}` : ""}  (${runsText(d.runs)})`)
  if (d.description) context.out(oneLine(d.description, 300))
  context.out(`screens: ${d.screens.map((s) => `${s.id} (${s.type})`).join(", ")}`)
  context.out("flows:")
  for (const flow of detail.flows) context.out(`  ${flow.name.padEnd(20)} ${flow.valid ? runsText(flow.runs) : "invalid"}  ${oneLine(flow.title ?? "", 60)}`.trimEnd())
  return 0
}

export function age(ms: number | undefined): string {
  if (ms === undefined) return ""
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`
}

function cardLines(card: ScreenCard, heads: Board["card"]): string[] {
  const more = card.active_count > 1 ? ` +${card.active_count - 1}` : ""
  const at = card.active[0] ? `${card.active[0].title}${more}` : card.status
  const facts = [at, age(card.duration_ms), card.cost_usd ? usd(card.cost_usd) : ""].filter(Boolean).join("  ")
  return [
    `${card.waiting ? "! " : ""}${card.title ?? card.flow}`,
    `${card.title ? `${card.flow}  ` : ""}${facts}`,
    ...(card.values ?? []).map((value, i) => (value === null || value === "" ? "" : `${heads[i]!.title}: ${value}${heads[i]!.unit ? ` ${heads[i]!.unit}` : ""}`)),
    card.error ? `error: ${card.error}` : "",
    card.run,
  ].filter(Boolean).map((line) => oneLine(line))
}

const fit = (text: string, width: number) => (text.length > width ? `${text.slice(0, width - 2)}..` : text.padEnd(width))

/** Columns side by side when the terminal is wide enough for the ones that hold cards, else one under the other. */
export function renderBoard(payload: Board, width: number): string[] {
  const columns = payload.columns.map((column) => {
    const lines = column.cards.slice(0, CARDS_SHOWN).flatMap((card) => [...cardLines(card, payload.card), ""])
    if (column.count > CARDS_SHOWN) lines.push(`+${column.count - CARDS_SHOWN} more`)
    return { head: `${column.title} (${column.count})`, lines }
  })
  const filled = columns.filter((column) => column.lines.length)
  const empty = columns.filter((column) => !column.lines.length)
  if (!filled.length) return ["no runs"]
  const cell = Math.min(40, Math.floor((width - 2 * (filled.length - 1)) / filled.length))
  const out: string[] = []
  if (cell >= MIN_WIDTH) {
    const row = (texts: string[]) => texts.map((t) => fit(t, cell)).join("  ").trimEnd()
    out.push(row(filled.map((c) => c.head.toUpperCase())), row(filled.map(() => "-".repeat(cell))))
    const height = Math.max(...filled.map((c) => c.lines.length))
    for (let i = 0; i < height; i++) out.push(row(filled.map((c) => c.lines[i] ?? "")))
  } else {
    for (const column of filled) {
      out.push(column.head.toUpperCase())
      for (const line of column.lines) out.push(line ? `  ${line.length > width - 2 ? fit(line, width - 2) : line}` : "")
    }
  }
  while (out.at(-1) === "") out.pop()
  if (empty.length) out.push("", `empty: ${empty.map((c) => c.head.slice(0, -" (0)".length)).join(", ")}`)
  return out
}

/** A domain name wins over a flow name. With none, every flow. */
function boardOf(data: ScreenData, name: string | undefined): { owner: Owner; screen: Screen; flows: string[] } {
  const plain: Screen = { id: "board", type: "board", columns: [] }
  if (name === undefined) return { owner: { kind: "domain", name: "all" }, screen: { ...plain, title: "All flows" }, flows: data.flows.map((f) => f.name) }
  const domain = data.domains.find((d) => d.name === name)
  if (domain) {
    if (!domain.def) throw new CliError(`${name} is invalid: openflow validate ${name}`)
    return { owner: { kind: "domain", name }, screen: domain.def.screens.find((s) => s.type === "board") ?? plain, flows: domain.def.flows }
  }
  const owner: Owner = { kind: "flow", name }
  const found = ownerOf(data, owner)
  if (!found) throw new CliError(`no domain or flow ${name}`)
  const flow = data.flows.find((f) => f.name === name)!
  return { owner, screen: flowScreens(flow).find((s) => s.type === "board") ?? plain, flows: found.flows }
}

/** A figures screen of the owner, named after it: `openflow board sales value`. */
function figuresOf(data: ScreenData, owner: Owner, id: string): Screen {
  const screens = ownerOf(data, owner)?.screens ?? []
  const screen = screens.find((s) => s.id === id)
  const figures = screens.filter((s) => s.type === "figures").map((s) => s.id)
  if (screen?.type === "figures") return screen
  throw new CliError(`${screen ? `${id} is not a figures screen` : `no screen ${id}`}${figures.length ? `: try ${figures.join(", ")}` : ""}`)
}

export const board: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 2, USAGE.board)
  const data = dataOf(context)
  const [name, id] = args.args
  const found = boardOf(data, name)
  const { owner, flows } = found
  const screen = id === undefined ? found.screen : figuresOf(data, owner, id)
  const payload = resolveScreen(data, owner, screen, flows)
  if (args.flag("json")) context.out(JSON.stringify(payload))
  else {
    const width = process.stdout.columns || Number(process.env.COLUMNS) || 100
    for (const line of payload.type === "figures" ? renderFigures(payload, width) : renderBoard(payload as Board, width)) context.out(line)
    for (const problem of payload.problems) context.err(oneLine(`warning: ${problem.path}: ${problem.message}`, 300))
  }
  return 0
}
