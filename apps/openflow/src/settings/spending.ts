// What the spending table works out before it draws. Pure, so it is tested without a page.
import type { LimitRow, LimitsPayload } from "../../../../src/flow/web/contract.ts"
import { parseNumber } from "../model/inputs.ts"

export const LEVELS: { level: LimitRow["level"]; title: string }[] = [
  { level: "all", title: "Everything" }, { level: "provider", title: "Providers" },
  { level: "domain", title: "Domains" }, { level: "flow", title: "Flows" },
]

/** What becomes of an agent at work: `on_over` of the project and of a flow. */
export const ON_OVER = [{ value: "stop", label: "Is stopped" }, { value: "finish", label: "Ends its work first" }]

/** Two decimals, as money is read; an amount under a cent keeps what makes it more than nothing. */
export const dollars = (usd: number): string => `$${usd.toFixed(usd > 0 && usd < 0.01 ? 3 : 2)}`

export const rowKey = (row: Pick<LimitRow, "level" | "name">): string => `${row.level}/${row.name}`
export const rowTitle = (row: LimitRow): string => (row.level === "all" ? "Everything" : row.title ?? row.name)

export const capReached = (row: LimitRow): boolean => row.day_cost_usd !== null && row.spent >= row.day_cost_usd
/** Part of the cap that is used, 0 to 1. */
export const capShare = (row: LimitRow): number => (row.day_cost_usd === null ? 0 : row.day_cost_usd <= 0 ? 1 : Math.min(1, row.spent / row.day_cost_usd))

export function leftText(row: LimitRow): string {
  if (row.day_cost_usd === null) return "No cap"
  return capReached(row) ? "Reached, runs wait" : `${dollars(row.day_cost_usd - row.spent)} left`
}

export const unpricedText = (count: number): string =>
  count <= 0 ? "" : count === 1 ? "1 call has no known price and is not counted" : `${count} calls have no known price and are not counted`

export function todayText(data: LimitsPayload): string {
  const all = data.rows.find((row) => row.level === "all")
  const at = new Date(data.resets_at)
  const ends = Number.isNaN(at.getTime()) ? "" : ` The day ends at ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} your time.`
  return `${dollars(all?.spent ?? 0)} spent today.${ends}`
}

export function uncoveredText(data: LimitsPayload): string {
  if (!data.uncovered.length) return ""
  const names = data.uncovered.map((id) => data.rows.find((row) => row.level === "provider" && row.name === id)?.title ?? id)
  return `No cap covers ${names.join(", ")}, so ${names.length > 1 ? "they" : "it"} can spend without limit.`
}

/** A flow with nothing to say today is folded away. */
export const idleFlow = (row: LimitRow): boolean => row.level === "flow" && row.day_cost_usd === null && !row.spent && !row.unknown

export function flowRows(rows: LimitRow[], all: boolean, search: string): LimitRow[] {
  const needle = search.trim().toLowerCase()
  return rows.filter((row) => row.level === "flow" && (all || !idleFlow(row)) && (!needle || `${rowTitle(row)} ${row.name}`.toLowerCase().includes(needle)))
}

/** What was typed as a daily cap, in dollars, or null when it is not an amount. A comma is a decimal point. */
export function parseCap(text: string): number | null {
  const plain = text.trim().replace(/^\$\s*/, "")
  return /^[\d.,]+$/.test(plain) ? parseNumber(plain) ?? null : null
}
