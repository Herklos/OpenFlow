// `type: occurrence` triggers: one run for each date of a repeating record. .flows/state/occurrences.json holds which
// dates were answered and what still has to be started.
import { dayPart, occurrences } from "../../calendar/repeat.ts"
import { addWorkdays, addWorkhours, calendarOf } from "../../calendar/work.ts"
import { DURATION } from "../../def/auto/timing.ts"
import { addDays, parseWhen, timeText } from "../../def/functions/dates.ts"
import { loadKinds } from "../../records/kinds.ts"
import { recordView } from "../../records/query.ts"
import { listRecords } from "../../records/store.ts"
import type { Applied } from "../../run/index.ts"
import { configZone, dayStart, inZone } from "../../time/zone.ts"
import type { Json, LoadedFlow, LoadedKind, OccurrenceTrigger } from "../../types.ts"
import { renderInputs, triggeredId } from "../flow-trigger.ts"
import { stateFile } from "../state.ts"

const DAY_MS = 86_400_000
/** A date that passed longer ago than this, with no host running, starts nothing. */
const MISSED_MS = 7 * DAY_MS
/** Answered dates are remembered longer, so that a clock set back starts nothing again. */
const KEEP_MS = 40 * DAY_MS
const PER_PASS = 50
const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

export type OccurrenceFiring = { flow: string; inputs: Record<string, Json>; run: string; trigger: "occurrence" }
type Seen = { since: string; done: Record<string, string> }
type State = { triggers: Record<string, Seen>; pending: Record<string, OccurrenceFiring> }

/** How far ahead of now a date can be and already be due. */
function lead(before: string | undefined): number {
  const [, n = "0", unit = "d"] = DURATION.exec(before ?? "") ?? []
  if (unit === "wd") return (Number(n) * 2 + 30) * DAY_MS
  if (unit === "wh") {
    const [open, close] = calendarOf({}).hours ?? [0, 1440]
    return (Math.ceil((Number(n) * 60) / (close - open)) * 2 + 30) * DAY_MS
  }
  return Number(n) * (unit === "d" ? DAY_MS : UNIT_MS[unit]!)
}

/** When the run of a date is due: `before` counted back from its start, in days by the calendar. */
function momentOf(date: string, before: string | undefined): Date {
  const start = parseWhen(date)!
  const [, n = "0", unit = "d"] = DURATION.exec(before ?? "") ?? []
  if (unit === "d") return parseWhen(addDays(start, -Number(n)))!.at
  if (unit === "wd") return parseWhen(addWorkdays(calendarOf({}), start, -Number(n)))!.at
  if (unit === "wh") return parseWhen(addWorkhours(calendarOf({}), start, -Number(n)))!.at
  return new Date(start.at.getTime() - Number(n) * UNIT_MS[unit]!)
}

export function createOccurrences(root: string, log: (line: string) => void) {
  const state = stateFile<State>(root, "occurrences.json", { triggers: {}, pending: {} })
  const { triggers, pending } = state.data
  const reported = new Set<string>()
  const once = (line: string) => {
    if (!reported.has(line)) log(line)
    reported.add(line)
  }

  /** Adds what is due to `pending`. True when the state changed. */
  function look(flow: string, trigger: OccurrenceTrigger, seen: Seen, key: string, kinds: LoadedKind[], now: Date, zone: string | undefined): boolean {
    const def = kinds.find((k) => k.name === trigger.kind)?.def
    if (!def?.repeat) return false
    const done = new Set(def.statuses.filter((status) => status.done).map((status) => status.id))
    const today = parseWhen(dayPart(timeText(now)))!
    const from = addDays(today, -MISSED_MS / DAY_MS - 1)
    const to = addDays(today, Math.ceil(lead(trigger.before) / DAY_MS) + 1)
    let changed = false
    let left = PER_PASS
    for (const record of listRecords(root, def.name, kinds).records) {
      if (record.broken || done.has(record.status)) continue
      let dates: string[]
      try { dates = occurrences(def.repeat, record.fields, from, to, zone) } catch (e) {
        once(`trigger of ${flow}, ${record.id}: ${(e as Error).message}`)
        continue
      }
      for (const date of dates) {
        const day = dayPart(date)
        const entry = `${record.id} ${day}`
        if (seen.done[entry] !== undefined) continue
        const moment = momentOf(date, trigger.before)
        // A date still ahead counts however long ago its run was due: the record may be new, or nothing ran since.
        const last = Math.max(moment.getTime(), parseWhen(date)!.at.getTime())
        if (moment > now || now.getTime() - last > MISSED_MS) continue
        // Days that were over when the trigger was first seen are not its business.
        if (dayStart(parseWhen(day)!.at, zone, 1).toISOString() <= seen.since) continue
        if (left-- === 0) return changed
        seen.done[entry] = new Date(last).toISOString()
        changed = true
        const run = triggeredId(moment.toISOString(), key, record.id, day)
        try {
          pending[run] = { flow, inputs: renderInputs(trigger.inputs, { record: recordView(record), occurrence: day }), run, trigger: "occurrence" }
        } catch (e) {
          log(`trigger of ${flow}, ${record.id} on ${day}: ${(e as Error).message}`)
        }
      }
    }
    return changed
  }

  /** Each run is on disk as pending before it is asked for, under an id its date gives: a killed host starts it once. */
  async function fire(flows: LoadedFlow[], now: Date, start: (firing: OccurrenceFiring) => Promise<Applied>): Promise<number> {
    let changed = false
    const kinds = loadKinds(root)
    for (const flow of flows) {
      const count = new Map<string, number>()
      for (const trigger of flow.def?.triggers ?? []) {
        if (trigger.type !== "occurrence") continue
        const n = count.get(trigger.kind) ?? 0
        count.set(trigger.kind, n + 1)
        const key = `${flow.name}:${trigger.kind}#${n}`
        if (!triggers[key]) {
          triggers[key] = { since: now.toISOString(), done: {} }
          changed = true
        }
        const zone = flow.def!.timezone ?? configZone()
        try {
          if (inZone(zone, () => look(flow.name, trigger, triggers[key]!, key, kinds, now, zone))) changed = true
        } catch (e) {
          once(`trigger of ${flow.name}: ${(e as Error).message}`)
        }
      }
    }
    for (const seen of Object.values(triggers)) {
      for (const [entry, moment] of Object.entries(seen.done)) {
        if (now.getTime() - Date.parse(moment) <= KEEP_MS) continue
        delete seen.done[entry]
        changed = true
      }
    }
    if (changed) state.save()
    let fired = 0
    for (const [run, firing] of Object.entries(pending)) {
      let result: Applied
      try { result = await start(firing) } catch (e) { result = { ok: false, error: "engine_error", message: (e as Error).message } }
      if (!result.ok && result.error === "closed") break
      if (!result.ok) log(`trigger of ${firing.flow}: ${result.message}`)
      else fired++
      delete pending[run]
      state.save()
    }
    return fired
  }

  return { fire }
}
