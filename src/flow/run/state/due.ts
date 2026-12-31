// Dates that act: `wait.until`, and the due date and reminder of a question.
import { renderTemplate } from "../../def/index.ts"
import { afterWorkdays, afterWorkhours, calendarOf } from "../../calendar/work.ts"
import { DURATION } from "../../def/auto/timing.ts"
import { parseWhen, timeText } from "../../def/functions/dates.ts"
import { dayStart, zoneOf } from "../../time/zone.ts"
import { ANYONE } from "../../people/may.ts"
import type { HumanNode, HumanRequest, Json, WaitNode } from "../../types.ts"
import { textOf, type Scope } from "../scope.ts"

const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

/** A plain date means its start, or with `end` the moment it is over. */
function instant(what: string, value: Json, scope: Scope, end = false): string | undefined {
  if (value === null || value === "") return
  const found = typeof value === "string" ? parseWhen(value, zoneOf(scope)) : undefined
  if (!found) throw new Error(`${what} is not a date: ${JSON.stringify(value).slice(0, 60)}`)
  return (end && found.dateOnly ? dayStart(found.at, found.zone, 1) : found.at).toISOString()
}

export function waitUntil(node: WaitNode, scope: Scope, now: number): string {
  if (node.until === undefined) return new Date(now + (node.duration_ms ?? 0)).toISOString()
  const found = instant("until", renderTemplate(node.until, scope), scope)
  if (!found) throw new Error(`until gave no date: ${node.until}`)
  return found
}

/** The moment a wait for something gives up. */
export const upTo = (node: WaitNode, scope: Scope, now: Date): string | undefined => (node.up_to === undefined ? undefined : moment("up_to", node.up_to, scope, now.toISOString()))

/** An empty template result sets no date. */
function moment(what: "due" | "remind" | "up_to", text: string, scope: Scope, since: string): string | undefined {
  const value = DURATION.test(text) ? text : renderTemplate(text, scope)
  // A template may give a duration too, such as "{{ item.urgent ? '4h' : '2d' }}".
  const match = typeof value === "string" ? DURATION.exec(value.trim()) : null
  if (match?.[2] === "wd") return afterWorkdays(calendarOf(scope), new Date(since), Number(match[1]), zoneOf(scope)).toISOString()
  if (match?.[2] === "wh") return afterWorkhours(calendarOf(scope), new Date(since), Number(match[1]), zoneOf(scope)).toISOString()
  if (match) return new Date(Date.parse(since) + Number(match[1]) * UNITS[match[2]!]!).toISOString()
  return instant(what, value, scope, what !== "remind")
}

export function asked(node: Pick<HumanNode, "assignee" | "except" | "due" | "remind" | "on_due">, scope: Scope, since: string): Pick<HumanRequest, "assignee" | "except" | "due" | "remind" | "on_due"> {
  // An empty one is kept: a question meant for somebody is not open to all because nobody was named.
  const assignee = node.assignee === undefined ? undefined : textOf(renderTemplate(node.assignee, scope)).trim()
  const except = node.except === undefined ? "" : textOf(renderTemplate(node.except, scope))
  const due = node.due === undefined ? undefined : moment("due", node.due, scope, since)
  const remind = node.remind === undefined ? undefined : moment("remind", node.remind, scope, since)
  return {
    ...(assignee === undefined || assignee.toLowerCase() === ANYONE ? {} : { assignee }),
    ...(except ? { except } : {}),
    ...(due ? { due } : {}),
    ...(remind ? { remind } : {}),
    ...(due && node.on_due ? { on_due: node.on_due } : {}),
  }
}

/** What time alone does to an open question. A due date that decides leaves nothing to remind of. */
export function duePlan(request: HumanRequest, reminded: boolean, now: number): { act?: "expire" | "remind"; wake?: number } {
  const due = request.on_due && request.due ? Date.parse(request.due) : Infinity
  if (due <= now) return { act: "expire" }
  const remind = !reminded && request.remind ? Date.parse(request.remind) : Infinity
  if (remind <= now) return { act: "remind" }
  const wake = Math.min(due, remind)
  return Number.isFinite(wake) ? { wake } : {}
}

export const isLate = (request: HumanRequest, now = Date.now()) => !!request.due && Date.parse(request.due) <= now

/** Who is asked and by when, as shown in a terminal. Empty when the question says neither. */
export function askedLine(request: HumanRequest, now = Date.now()): string {
  const due = request.due ? `due ${timeText(new Date(request.due)).slice(0, 16).replace("T", " ")}${isLate(request, now) ? " (late)" : ""}` : ""
  const then = request.on_due ? `then ${request.on_due}` : ""
  // "owner" is no name of `people`, so it keeps nobody out; a value that was empty leaves a comma.
  const kept = [...new Set((request.except ?? "").split(",").map((name) => name.trim()))].filter((name) => name && name !== "owner")
  return [request.assignee ? `for ${request.assignee}` : "", kept.length ? `not ${kept.join(", ")}` : "", due, due ? then : ""].filter(Boolean).join(", ")
}
