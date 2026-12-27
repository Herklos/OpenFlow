// A month of runs by the day they belong to, and what schedules will start.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseWhen } from "../def/functions/dates.ts"
import { isDateTime, isDay } from "../def/value/look.ts"
import { nextMatch, parseCron } from "../host/cron.ts"
import { configZone, currentZone, dayStart } from "../time/zone.ts"
import type { Json, Screen } from "../types.ts"
import type { CalendarItem, CalendarPlan, RunSummary } from "../web/contract.ts"
import { cardRuns, cut, evaluateSafely, runScope, waitingRuns, type Report, type ScreenData } from "./data.ts"
import { dayOf } from "./metrics.ts"

const ITEMS_MAX = 500
const PLANNED_MAX = 200
/** Runs read whole for the `date` expression. */
const SCAN_MAX = 1000

const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10)

/** The weeks that the month touches, with room for one that starts on a Saturday or a Sunday. */
export function weeks(month: string): { from: string; to: string } {
  const [year, number] = month.split("-").map(Number) as [number, number]
  const first = Date.UTC(year, number - 1, 1)
  const last = Date.UTC(year, number, 0)
  const weekday = (time: number) => new Date(time).getUTCDay()
  const before = Math.max(weekday(first), (weekday(first) + 6) % 7, (weekday(first) + 1) % 7)
  const after = Math.max(6 - weekday(last), (7 - weekday(last)) % 7, (12 - weekday(last)) % 7)
  return { from: utcDay(first - before * 86_400_000), to: utcDay(last + after * 86_400_000) }
}

/** A date stays that day; a date and time is the local day it falls on. */
function dayGiven(value: Json): string | undefined {
  if (typeof value !== "string") return
  if (isDay(value)) return value
  if (isDateTime(value)) return dayOf(parseWhen(value)!.at.getTime())
}

/** When the host last fired each schedule, for `every`. */
function fired(root: string): Record<string, { last?: string }> {
  try { return JSON.parse(readFileSync(join(root, ".flows", "state", "triggers.json"), "utf8")) as Record<string, { last?: string }> } catch { return {} }
}

/** What schedules of the flows start after now, inside `from`..`to`, soonest first. */
function planned(data: ScreenData, scope: ReadonlySet<string>, from: string, to: string): CalendarPlan[] {
  const start = Math.max(data.now, parseWhen(from)!.at.getTime() - 1)
  const end = dayStart(parseWhen(to)!.at, currentZone(), 1).getTime() - 1
  const state = fired(data.root)
  const times: { flow: string; at: number }[] = []
  for (const flow of data.flows) {
    if (!scope.has(flow.name)) continue
    for (const [i, trigger] of (flow.def?.triggers ?? []).entries()) {
      if (trigger.type !== "schedule") continue
      let count = 0
      if (trigger.every_ms !== undefined) {
        const last = Date.parse(state[`${flow.name}#${i}:${trigger.every_ms}`]?.last ?? "")
        // Overdue fires at the next tick; never fired counts from now.
        let at = Number.isNaN(last) ? data.now + trigger.every_ms : Math.max(last + trigger.every_ms, data.now)
        if (at <= start) at += Math.ceil((start + 1 - at) / trigger.every_ms) * trigger.every_ms
        for (; at <= end && count < PLANNED_MAX; at += trigger.every_ms, count++) times.push({ flow: flow.name, at })
        continue
      }
      let cron: ReturnType<typeof parseCron>
      try { cron = parseCron(trigger.cron!) } catch { continue }
      const zone = flow.def!.timezone ?? configZone()
      for (let at = nextMatch(cron, new Date(start), new Date(end), zone); at && count < PLANNED_MAX; at = nextMatch(cron, at, new Date(end), zone), count++) {
        times.push({ flow: flow.name, at: at.getTime() })
      }
    }
  }
  return times.sort((a, b) => a.at - b.at).slice(0, PLANNED_MAX).map(({ flow, at }) => ({ flow, day: dayOf(at), at: new Date(at).toISOString() }))
}

export function calendar(data: ScreenData, screen: Screen & { type: "calendar" }, scope: ReadonlySet<string>, report: Report, asked?: string) {
  const month = asked ?? dayOf(data.now).slice(0, 7)
  const { from, to } = weeks(month)
  const waiting = waitingRuns(data)
  const items: CalendarItem[] = []
  let undated = 0
  const dayFor = (run: RunSummary): string | undefined => {
    if (screen.date === undefined) return dayOf(Date.parse(run.created_at))
    const full = data.run(run.id)
    return full && dayGiven(evaluateSafely(report, "date", screen.date, runScope(data, run, full), run.id))
  }
  const runs = cardRuns(data, scope)
  for (const run of screen.date === undefined ? runs : runs.slice(0, SCAN_MAX)) {
    const day = dayFor(run)
    if (day === undefined) undated++
    else if (day >= from && day <= to) {
      items.push({ run: run.id, flow: run.flow, title: run.title ? cut(run.title) : undefined, status: run.status, waiting: waiting.has(run.id), day })
    }
  }
  if (items.length > ITEMS_MAX) report.add("calendar", `only the newest ${ITEMS_MAX} of ${items.length} runs of this month are shown`)
  return { type: "calendar" as const, month, from, to, items: items.slice(0, ITEMS_MAX), planned: planned(data, scope, from, to), undated }
}
