// Five-field cron in local time: minute hour day-of-month month day-of-week.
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

const dayMatches = (c: Cron, at: Date) => {
  const day = c.day.has(at.getDate())
  const weekday = c.weekday.has(at.getDay())
  return c.either ? day || weekday : day && weekday
}

/** The first matching minute after `after`, up to `until`. */
export function nextMatch(c: Cron, after: Date, until: Date): Date | undefined {
  let at = new Date((Math.floor(after.getTime() / 60_000) + 1) * 60_000)
  while (at <= until) {
    if (!c.month.has(at.getMonth() + 1)) at = new Date(at.getFullYear(), at.getMonth() + 1, 1)
    else if (!dayMatches(c, at)) at = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1)
    // Stepping in milliseconds keeps moving forward across a daylight saving change.
    else if (!c.hour.has(at.getHours())) at = new Date(at.getTime() + (60 - at.getMinutes()) * 60_000)
    else if (!c.minute.has(at.getMinutes())) at = new Date(at.getTime() + 60_000)
    else return at
  }
}
