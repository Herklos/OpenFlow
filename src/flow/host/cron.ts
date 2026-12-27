// Five-field cron on the clock of a time zone: minute hour day-of-month month day-of-week.
import { instantOf, wallOf, wallOfTime, wallTime, type Wall } from "../time/zone.ts"

export type Cron = { minute: Set<number>; hour: Set<number>; day: Set<number>; month: Set<number>; weekday: Set<number>; either: boolean }

const RANGES: [string, number, number][] = [["minute", 0, 59], ["hour", 0, 23], ["day of month", 1, 31], ["month", 1, 12], ["day of week", 0, 7]]

function field(text: string, [name, low, high]: [string, number, number]): Set<number> {
  const out = new Set<number>()
  for (const part of text.split(",")) {
    const match = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    const bad = () => new Error(`cron ${name}: cannot read "${part}"`)
    if (!match) throw bad()
    const [, star, first, last, step] = match
    const from = star ? low : Number(first)
    // `a/n` runs from a to the end of the range.
    const to = star ? high : last !== undefined ? Number(last) : step !== undefined ? high : from
    const by = step === undefined ? 1 : Number(step)
    if (from < low || to > high || from > to || by < 1) throw bad()
    for (let v = from; v <= to; v += by) out.add(v)
  }
  return out
}

export function parseCron(text: string): Cron {
  const parts = text.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error("cron needs five fields")
  const [minute, hour, day, month, weekday] = parts.map((part, i) => field(part, RANGES[i]!)) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>]
  if (weekday.delete(7)) weekday.add(0)
  // Both day fields restricted: either one matches, as in Vixie cron.
  return { minute, hour, day, month, weekday, either: !parts[2]!.startsWith("*") && !parts[4]!.startsWith("*") }
}

const dayMatches = (c: Cron, at: Wall) => {
  const day = c.day.has(at.d)
  const weekday = c.weekday.has(new Date(wallTime(at)).getUTCDay())
  return c.either ? day || weekday : day && weekday
}

/** The clock reading to go on from when this one does not match, or nothing when it does. */
function later(c: Cron, at: Wall): number | undefined {
  const start = { ...at, h: 0, min: 0, s: 0, ms: 0 }
  if (!c.month.has(at.m)) return wallTime({ ...start, m: at.m + 1, d: 1 })
  if (!dayMatches(c, at)) return wallTime({ ...start, d: at.d + 1 })
  if (!c.hour.has(at.h)) return wallTime({ ...at, min: 60 })
  if (!c.minute.has(at.min)) return wallTime({ ...at, min: at.min + 1 })
}

/** Longer than any jump of the clocks in one night. */
const JUMP_MS = 3 * 3_600_000

/**
 * The first matching minute after `after`, up to `until`. When the clocks jump, a time of day that is skipped runs as
 * much later, and one that comes twice runs once; a schedule of every hour keeps running every real hour.
 */
export function nextMatch(c: Cron, after: Date, until: Date, zone?: string): Date | undefined {
  const next = (Math.floor(after.getTime() / 60_000) + 1) * 60_000
  if (c.hour.size === 24) {
    for (let at = new Date(next); at <= until; ) {
      const wall = wallOf(at, zone)
      const skip = later(c, wall)
      if (skip === undefined) return at
      // By elapsed time within a day, so that a jump of the clocks neither repeats nor stops the walk.
      const coarse = !c.month.has(wall.m) || !dayMatches(c, wall)
      at = coarse ? new Date(Math.max(instantOf(wallOfTime(skip), zone).getTime(), at.getTime() + 60_000)) : new Date(at.getTime() + (skip - wallTime(wall)))
    }
    return
  }
  const last = wallTime(wallOf(until, zone)) + JUMP_MS
  for (let time = wallTime(wallOf(new Date(next), zone)) - JUMP_MS; time <= last; ) {
    const wall = wallOfTime(time)
    const skip = later(c, wall)
    if (skip !== undefined) time = skip
    else {
      const at = instantOf(wall, zone)
      if (at > after && at <= until) return at
      time += 60_000
    }
  }
}
