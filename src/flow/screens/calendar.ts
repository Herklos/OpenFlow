// A month of runs by the day they belong to, and what schedules will start.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { isDateTime, isDay } from "../def/value/look.ts"
import { nextMatch, parseCron } from "../host/cron.ts"
import type { Json, Screen } from "../types.ts"
import type { CalendarItem, CalendarPlan, RunSummary } from "../web/contract.ts"
import { cardRuns, cut, evaluateSafely, runScope, waitingRuns, type Report, type ScreenData } from "./data.ts"
import { dayOf } from "./metrics.ts"

const ITEMS_MAX = 500
const PLANNED_MAX = 200
/** Runs read whole for the `date` expression. */
const SCAN_MAX = 1000

const noon = (year: number, month: number, day: number) => new Date(year, month, day, 12)

/** The weeks that the month touches, with room for one that starts on a Saturday or a Sunday. */
function weeks(month: string) {
  const [year, number] = month.split("-").map(Number) as [number, number]
  const first = noon(year, number - 1, 1)
  const last = noon(year, number, 0)
  const from = noon(year, number - 1, 1 - Math.max(first.getDay(), (first.getDay() + 6) % 7, (first.getDay() + 1) % 7))
  const to = noon(year, number - 1, last.getDate() + Math.max(6 - last.getDay(), (7 - last.getDay()) % 7, (12 - last.getDay()) % 7))
  return { from, to }
}

/** A date stays that day; a date and time is the local day it falls on. */
function dayGiven(value: Json): string | undefined {
  if (typeof value !== "string") return
  if (isDay(value)) return value
  if (isDateTime(value)) return dayOf(Date.parse(value.replace(" ", "T")))
}

/** When the host last fired each schedule, for `every`. */
function fired(root: string): Record<string, { last?: string }> {
  try { return JSON.parse(readFileSync(join(root, ".flows", "state", "triggers.json"), "utf8")) as Record<string, { last?: string }> } catch { return {} }
}

/** What schedules of the flows start after now, inside `from`..`to`, soonest first. */
function planned(data: ScreenData, scope: ReadonlySet<string>, from: Date, to: Date): CalendarPlan[] {
  const start = Math.max(data.now, new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime() - 1)
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getTime() - 1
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
      for (let at = nextMatch(cron, new Date(start), new Date(end)); at && count < PLANNED_MAX; at = nextMatch(cron, at, new Date(end)), count++) {
        times.push({ flow: flow.name, at: at.getTime() })
      }
    }
  }
  return times.sort((a, b) => a.at - b.at).slice(0, PLANNED_MAX).map(({ flow, at }) => ({ flow, day: dayOf(at), at: new Date(at).toISOString() }))
}

export function calendar(data: ScreenData, screen: Screen & { type: "calendar" }, scope: ReadonlySet<string>, report: Report, asked?: string) {
  const month = asked ?? dayOf(data.now).slice(0, 7)
  const range = weeks(month)
  const from = dayOf(range.from.getTime())
  const to = dayOf(range.to.getTime())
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
  return { type: "calendar" as const, month, from, to, items: items.slice(0, ITEMS_MAX), planned: planned(data, scope, range.from, range.to), undated }
}
