// timeline, table and needs.
import type { Json, Screen } from "../types.ts"
import type { ScreenNeed, TableCell } from "../web/contract.ts"
import { card, cardRuns, cut, DONE, evaluateSafely, lineage, runScope, type Report, type ScreenData } from "./data.ts"

const BARS_MAX = 200
const ROWS_MAX = 100
const DAY = 86_400_000

export function timeline(data: ScreenData, screen: Screen & { type: "timeline" }, scope: ReadonlySet<string>) {
  const from = data.now - screen.days * DAY
  const runs = cardRuns(data, scope).filter((run) => !DONE.has(run.status) || Date.parse(run.ended_at ?? run.created_at) >= from)
  return {
    type: "timeline" as const, days: screen.days, from: new Date(from).toISOString(), to: new Date(data.now).toISOString(),
    total: runs.length, bars: runs.slice(0, BARS_MAX).map((run) => card(data, run)),
  }
}

const cell = (value: Json): TableCell => {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value
  return cut(typeof value === "string" ? value : JSON.stringify(value))
}

export function table(data: ScreenData, screen: Screen & { type: "table" }, scope: ReadonlySet<string>, report: Report) {
  const runs = cardRuns(data, scope)
  const rows = runs.slice(0, ROWS_MAX).flatMap((run) => {
    const full = data.run(run.id)
    if (!full) return []
    const values = runScope(data, run, full)
    const cells = screen.columns.map((column, i) => cell(evaluateSafely(report, `columns.${i}.value`, column.value, values, run.id)))
    return [{ run: run.id, flow: run.flow, title: run.title ? cut(run.title) : undefined, status: run.status, cells }]
  })
  return { type: "table" as const, columns: screen.columns.map((column) => column.title), total: runs.length, rows }
}

/** What waits for a person in these flows, child runs included, oldest first. */
export function needs(data: ScreenData, scope: ReadonlySet<string>) {
  const inScope = (run: string) => lineage(data, run).some((id) => scope.has(data.byId.get(id)!.flow))
  const out: ScreenNeed[] = data.needs().filter((need) => inScope(need.run)).map((need) => ({
    kind: need.request.kind, run: need.run, flow: need.flow, title: need.title ? cut(need.title) : undefined,
    node: need.node, node_title: need.node_title, index: need.index, since: need.request.since,
    options: need.request.options.map((o) => ({ id: o.id, label: cut(o.label), recommended: o.recommended })),
  }))
  for (const run of data.runs) {
    if (run.status !== "paused" || !inScope(run.id)) continue
    const pause = data.run(run.id)?.pause
    if (pause?.reason !== "budget") continue
    out.push({ kind: "paused", run: run.id, flow: run.flow, title: run.title ? cut(run.title) : undefined, since: run.started_at ?? run.created_at, note: cut(pause.message ?? "over its budget") })
  }
  return { type: "needs" as const, needs: out.sort((a, b) => a.since.localeCompare(b.since)) }
}
