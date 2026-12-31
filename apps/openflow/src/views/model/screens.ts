// What the domain and flow screens work out before they draw. Pure, so it is tested without a page.
import type { ScreenType } from "../../../../../src/flow/types.ts"
import type { ConnectorItem, ConnectorKind, ConnectorState, DomainGraphEdge, FlowGraphNode, NeedItem, ScreenCard, ScreenNeed, ScreenPayload, ScreenRef } from "../../../../../src/flow/web/contract.ts"
import { duration, plural } from "../../model/format.ts"

export const SCREEN_NAMES: Record<ScreenType, string> = { board: "Board", graph: "Graph", timeline: "Timeline", table: "Table", needs: "Needs you", connectors: "Connectors", metrics: "Metrics", form: "Form", documents: "Documents", calendar: "Calendar", dashboard: "Dashboard", records: "Records", figures: "Figures" }

export const domainHref = (name: string, screen?: string) => `/domain?name=${encodeURIComponent(name)}${screen ? `&screen=${encodeURIComponent(screen)}` : ""}` as const
export const runHref = (run: string) => `/run?id=${encodeURIComponent(run)}` as const
export const flowHref = (name: string) => `/flow?name=${encodeURIComponent(name)}` as const

export const pickScreen = (screens: ScreenRef[], wanted: string | undefined): ScreenRef | undefined => screens.find((s) => s.id === wanted) ?? screens[0]

/** The screens a flow file declares, without its own graph: that is the first tab already. */
export const flowTabs = (name: string, screens: { id: string; type: ScreenType; title?: string; flow?: string }[] = []): ScreenRef[] =>
  screens.filter((s) => !(s.type === "graph" && (s.flow ?? name) === name)).map((s) => ({ id: s.id, type: s.type, title: s.title ?? SCREEN_NAMES[s.type] }))

export function countsText(runs: { total: number; active: number; waiting: number }): string {
  return [plural(runs.total, "run"), runs.active ? `${runs.active} in progress` : "", runs.waiting ? `${runs.waiting} waiting for you` : ""].filter(Boolean).join(", ")
}

/** The requests behind a card: its own, or those of a child run it is waiting on. */
export function cardNeeds(card: ScreenCard, needs: NeedItem[]): NeedItem[] {
  if (!card.waiting) return []
  const runs = new Set([card.run, ...card.active.map((a) => a.run)])
  return needs.filter((need) => runs.has(need.run))
}

export function stepText(card: ScreenCard): string {
  const names = [...new Set(card.active.map((a) => a.title))].slice(0, 2)
  const more = card.active_count - names.length
  return names.length ? `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}` : ""
}

/** Time a card has taken: still counting while it has not ended. */
export function cardElapsed(card: ScreenCard, now: number): string {
  if (card.started_at && !card.ended_at && card.status !== "failed" && card.status !== "cancelled" && card.status !== "succeeded") return duration(now - Date.parse(card.started_at))
  return card.duration_ms === undefined ? "" : duration(card.duration_ms)
}

/** The column a phone opens on: where a person is needed, else the first with cards. */
export function firstColumn(columns: { id: string; cards: ScreenCard[] }[]): string {
  return (columns.find((c) => c.cards.some((card) => card.waiting)) ?? columns.find((c) => c.cards.length) ?? columns[0])?.id ?? ""
}

export const needKey = (need: { run: string; node?: string; index?: number }) => `${need.run}/${need.node ?? ""}/${need.index ?? ""}`

/** The screen's waiting requests, in the shell's full form, and the paused runs that have none. */
export function splitNeeds(screen: ScreenNeed[], all: NeedItem[]): { asked: NeedItem[]; paused: ScreenNeed[] } {
  const wanted = new Set(screen.map(needKey))
  return { asked: all.filter((need) => wanted.has(needKey(need))), paused: screen.filter((need) => need.kind === "paused") }
}

// ---- timeline ----------------------------------------------------------------------------------------------

export type Axis = { start: number; end: number; now: number }
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** The window, narrowed to where there are runs, so a young project is not a sliver at the right edge. */
export function timeAxis(bars: ScreenCard[], from: string, to: string): Axis {
  const now = Date.parse(to)
  const earliest = Math.min(...bars.map((b) => Date.parse(b.started_at ?? b.created_at)), now)
  const start = Math.max(Date.parse(from), Math.min(earliest - (now - earliest) * 0.04, now - 60_000))
  return { start, now, end: now + (now - start) * 0.04 }
}

const place = (axis: Axis, time: number) => Math.min(100, Math.max(0, ((time - axis.start) / (axis.end - axis.start)) * 100))
export const nowPosition = (axis: Axis) => place(axis, axis.now)

/** Left and width in percent. A run still going reaches now. */
export function barBox(card: ScreenCard, axis: Axis): { left: number; width: number } {
  const began = Date.parse(card.started_at ?? card.created_at)
  const ended = card.ended_at ? Date.parse(card.ended_at) : card.status === "failed" || card.status === "cancelled" || card.status === "succeeded" ? began : axis.now
  const left = place(axis, began)
  return { left, width: Math.max(0, place(axis, ended) - left) }
}

const STEPS = [10_000, 30_000, 60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000, HOUR, 2 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY]

/** At most `most` round local times on the axis. */
export function ticks(axis: Axis, most = 6): { at: number; label: string }[] {
  const span = axis.end - axis.start
  const step = STEPS.find((s) => span / s <= most) ?? STEPS[STEPS.length - 1]!
  const shift = new Date(axis.start).getTimezoneOffset() * 60_000
  const out: { at: number; label: string }[] = []
  for (let time = Math.ceil((axis.start - shift) / step) * step + shift; time < axis.now; time += step) {
    const date = new Date(time)
    const label = step >= DAY
      ? date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
      : date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(step < 60_000 ? { second: "2-digit" } : {}) })
    out.push({ at: place(axis, time), label })
  }
  return out
}

// ---- graphs ------------------------------------------------------------------------------------------------

export type Link = DomainGraphEdge & { id: string; loop: boolean }

/** Domain edges for the layout: an edge that closes a circle runs back as a siding. */
export function domainLinks(names: string[], edges: DomainGraphEdge[]): Link[] {
  const next = new Map<string, { to: string; at: number }[]>()
  edges.forEach((edge, at) => next.set(edge.from, [...next.get(edge.from) ?? [], { to: edge.to, at }]))
  const back = new Set<number>()
  const state = new Map<string, "open" | "done">()
  const visit = (name: string) => {
    state.set(name, "open")
    for (const { to, at } of next.get(name) ?? []) {
      if (state.get(to) === "open") back.add(at)
      else if (!state.has(to)) visit(to)
    }
    state.set(name, "done")
  }
  // Start where nothing leads in, so the circle is cut where it returns.
  const into = new Set(edges.filter((e) => e.from !== e.to).map((e) => e.to))
  for (const name of [...names.filter((n) => !into.has(n)), ...names]) if (!state.has(name)) visit(name)
  return edges.map((edge, at) => ({ ...edge, id: `${edge.kind}:${edge.from}>${edge.to}`, loop: back.has(at) }))
}

export function linkText(edge: DomainGraphEdge): string {
  const what = edge.kind === "call" ? "calls" : edge.kind === "record" ? `via ${(edge.records ?? []).join(", ")}` : edge.on === "succeeded" ? "on pass" : edge.on === "failed" ? "on fail" : "then"
  // Short, so it fits the track between two stops.
  return edge.count ? `${what} ${edge.count}x` : what
}

/** What a stop of the flow graph says about its runs, the state a person should see first. */
export function nodeMark(runs: FlowGraphNode["runs"]): { status: "waiting" | "running" | "failed"; text: string } | undefined {
  if (runs.waiting) return { status: "waiting", text: `${runs.waiting} waiting` }
  if (runs.active) return { status: "running", text: `${runs.active} running` }
  if (runs.failed) return { status: "failed", text: `${runs.failed} failed` }
}

/** A narrow screen stacks the flows nothing links to under the drawing, instead of side by side. */
export function stackLoose<L extends { width: number; height: number; boxes: { id: string; x: number; y: number; width: number; height: number; rank: number; row: number }[] }>(layout: L, loose: string[], size: { width: number; height: number; gap: number; margin: number }): L {
  const top = layout.boxes.length ? layout.height - size.margin + size.gap : size.margin
  const boxes = loose.map((id, i) => ({ id, x: size.margin, y: top + i * (size.height + size.gap), width: size.width, height: size.height, rank: 0, row: 0 }))
  if (!boxes.length) return layout
  const last = boxes[boxes.length - 1]!
  return { ...layout, boxes: [...layout.boxes, ...boxes], width: Math.max(layout.width, size.width + size.margin * 2), height: last.y + size.height + size.margin }
}

// ---- connectors and metrics --------------------------------------------------------------------------------

export const KIND_NAMES: Record<ConnectorKind, string> = { provider: "Providers", command: "Commands", skill: "Skills", script: "Scripts", prompt: "Prompt files", subflow: "Subflows", trigger: "Triggers", notify: "Notifications", connection: "Connections" }
export const STATE_LOOK: Record<ConnectorState, { word: string; mark: string }> = {
  ok: { word: "OK", mark: "succeeded" }, missing: { word: "Missing", mark: "failed" }, problem: { word: "Problem", mark: "interrupted" },
}
const RANK: Record<ConnectorState, number> = { missing: 0, problem: 1, ok: 2 }

export const problemsFirst = <T extends { state: ConnectorState }>(list: T[]): T[] => [...list].sort((a, b) => RANK[a.state] - RANK[b.state])

/** Grouped by kind, the kinds with something wrong first. */
export function byKind(items: ConnectorItem[]): { kind: ConnectorKind; items: ConnectorItem[] }[] {
  const kinds = Object.keys(KIND_NAMES) as ConnectorKind[]
  const groups = kinds.map((kind) => ({ kind, items: problemsFirst(items.filter((item) => item.kind === kind)) })).filter((g) => g.items.length)
  return groups.sort((a, b) => RANK[a.items[0]!.state] - RANK[b.items[0]!.state])
}

export const percent = (rate: number | null): string => (rate === null ? "None yet" : `${Math.round(rate * 100)}%`)
export const money = (usd: number): string => `$${usd.toFixed(usd !== 0 && usd < 1 ? 3 : 2)}`

type Pair = NonNullable<Extract<ScreenPayload, { type: "metrics" }>["pairs"]>[number]
const PAIR_FIGURES: Record<Pair["figure"], [string, (n: number) => string]> = {
  median_ms: ["Median duration", duration], cost_per_success_usd: ["Cost per succeeded run", money], runs: ["Runs", String],
}
const PAIR_GUARDS: Record<Pair["guard"], string> = { first_pass_rate: "First pass", success_rate: "Success rate" }
const VERDICTS: Record<Pair["verdict"], string> = { better: "Better", "not a gain yet": "Not a gain yet", worse: "Worse", same: "Same" }

/** A figure and its guard in words, each as it is now and as it was. */
export function pairText({ figure, now, before, guard, guard_now, guard_before, verdict }: Pair) {
  const [name, write] = PAIR_FIGURES[figure]
  return { name, value: `${write(now)}, was ${write(before)}`, guard: `${PAIR_GUARDS[guard]} ${percent(guard_now)}, was ${percent(guard_before)}`, verdict: VERDICTS[verdict] }
}

export type Day = Extract<ScreenPayload, { type: "metrics" }>["per_day"][number]
export const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
export function dayText(day: Day): string {
  const other = day.total - day.succeeded - day.failed
  return [plural(day.total, "run"), day.succeeded ? `${day.succeeded} succeeded` : "", day.failed ? `${day.failed} failed` : "", other ? `${other} other` : "", day.cost_usd ? money(day.cost_usd) : ""].filter(Boolean).join(", ")
}
