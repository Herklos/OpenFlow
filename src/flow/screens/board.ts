import type { BoardColumn, Screen } from "../types.ts"
import type { RunSummary, ScreenCard } from "../web/contract.ts"
import { activeNodes, card, cardRuns, evaluateSafely, runScope, type Report, type ScreenData } from "./data.ts"
import { cells, heads } from "./values.ts"

/** Cards sent per column; `count` has them all. */
export const CARDS_MAX = 50

export const DEFAULT_COLUMNS: BoardColumn[] = [
  { id: "queued", title: "Queued", status: ["queued"] },
  { id: "running", title: "Running", status: ["running"] },
  { id: "you", title: "Needs you", status: ["waiting", "paused"] },
  { id: "done", title: "Done", status: ["succeeded"] },
  { id: "failed", title: "Failed", status: ["failed", "cancelled"] },
]

const titleOf = (column: BoardColumn): string => column.title ?? `${column.id[0]!.toUpperCase()}${column.id.slice(1).replace(/[-_]/g, " ")}`

function matches(data: ScreenData, report: Report, path: string, column: BoardColumn, run: RunSummary, nodes: Set<string>): boolean {
  if (column.status && !column.status.includes(run.status)) return false
  if (column.nodes && !column.nodes.some((node) => nodes.has(node))) return false
  if (column.when === undefined) return true
  const full = data.run(run.id)
  return !!full && !!evaluateSafely(report, `${path}.when`, column.when, runScope(data, run, full), run.id)
}

export function board(data: ScreenData, screen: Screen & { type: "board" }, scope: ReadonlySet<string>, report: Report) {
  const declared = screen.columns.length ? screen.columns : DEFAULT_COLUMNS
  const columns = [...declared, { id: "other", title: "Other" }].map((column) => ({ id: column.id, title: titleOf(column), count: 0, cards: [] as ScreenCard[] }))
  for (const run of cardRuns(data, scope)) {
    const active = activeNodes(data, run)
    let index = declared.findIndex((column, i) => matches(data, report, `columns.${i}`, column, run, active.ids))
    if (index < 0) index = declared.length
    const column = columns[index]!
    column.count++
    if (column.cards.length >= CARDS_MAX) continue
    const shown = card(data, run, active)
    if (screen.card) shown.values = cells(data, run, screen.card, report, "card")
    column.cards.push(shown)
  }
  return { type: "board" as const, card: heads(screen.card ?? []), columns: columns.filter((column) => column.id !== "other" || column.count) }
}
