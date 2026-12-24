// timeline, table and needs.
import type { Screen } from "../types.ts"
import type { ScreenNeed } from "../web/contract.ts"
import { card, cardRuns, cut, DONE, lineage, type Report, type ScreenData } from "./data.ts"
import { cells, heads } from "./values.ts"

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

export function table(data: ScreenData, screen: Screen & { type: "table" }, scope: ReadonlySet<string>, report: Report) {
  const runs = cardRuns(data, scope)
  const rows = runs.slice(0, ROWS_MAX).flatMap((run) => {
    const found = cells(data, run, screen.columns, report, "columns")
    return found ? [{ run: run.id, flow: run.flow, title: run.title ? cut(run.title) : undefined, status: run.status, cells: found }] : []
  })
  return { type: "table" as const, columns: heads(screen.columns), total: runs.length, rows }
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
