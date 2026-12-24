// Who a question is for, when it is due and what happens by itself. Dates are read in the reader's own time.
import type { HumanRequest } from "../../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../../src/flow/web/contract.ts"

const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }
const DAY = 86_400_000
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** When the request is due. A duration counts from when it was asked; a date without a time lasts to its end. */
export function dueAt(request: Pick<HumanRequest, "due" | "since">): number | undefined {
  const due = request.due?.trim()
  if (!due) return undefined
  const span = /^(\d+)(ms|s|m|h|d)$/.exec(due)
  const day = DATE.exec(due)
  const at = span ? Date.parse(request.since) + Number(span[1]) * UNITS[span[2]!]!
    : day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 23, 59, 59, 999).getTime()
    : Date.parse(due)
  return Number.isFinite(at) ? at : undefined
}

const short = (at: number, now: number): string => {
  const date = new Date(at)
  const year = date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const }
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year })
}
const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0)
const count = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"}`

export type Due = { late: boolean; text: string; title: string }

export function dueInfo(request: Pick<HumanRequest, "due" | "since">, now: number): Due | undefined {
  const at = dueAt(request)
  if (at === undefined) return undefined
  const time = DATE.test(request.due!.trim()) ? undefined : { hour: "2-digit" as const, minute: "2-digit" as const }
  const title = `Due ${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", ...time })}`
  if (at < now) {
    const over = now - at
    const text = over >= DAY ? `Late by ${count(Math.floor(over / DAY), "day")}` : over >= UNITS.h! ? `Late by ${count(Math.floor(over / UNITS.h!), "hour")}` : "Late"
    return { late: true, text, title }
  }
  // Rounded, so a day that is 23 or 25 hours long still counts as one.
  const days = Math.round((midnight(at) - midnight(now)) / DAY)
  const text = days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : days <= 7 ? `Due in ${days} days` : `Due ${short(at, now)}`
  return { late: false, text, title }
}

const VERBS: Record<string, string> = { approve: "Approves", accept: "Accepts", reject: "Rejects", decline: "Declines", skip: "Skips" }

/** "Declines on its own on 28 Dec", from `on_due`. */
export function autoText(request: Pick<HumanRequest, "due" | "since" | "on_due" | "options">, now: number): string | undefined {
  const at = dueAt(request)
  if (at === undefined || !request.on_due) return undefined
  const label = request.options.find((o) => o.id === request.on_due)?.label ?? request.on_due
  const word = label.toLowerCase()
  const what = Object.hasOwn(VERBS, word) ? VERBS[word] : `Chooses “${label}”`
  return `${what} on its own ${at < now ? "now" : `on ${short(at, now)}`}`
}

/** Late first, then what is due soonest, then what has waited longest. */
export function sortNeeds(needs: NeedItem[], now: number): NeedItem[] {
  const rank = (need: NeedItem) => {
    const at = dueAt(need.request)
    return { late: at !== undefined && at < now ? 0 : 1, at: at ?? Number.MAX_SAFE_INTEGER, since: Date.parse(need.request.since) || 0 }
  }
  return [...needs].sort((a, b) => {
    const x = rank(a)
    const y = rank(b)
    return x.late - y.late || x.at - y.at || x.since - y.since
  })
}
