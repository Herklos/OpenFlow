// Times of day in config.yaml: `at: "08:00"` and `quiet: "22:00-07:00"`, in `timezone:` of the config, else the machine's.
import { configZone, instantOf, wallOf, wallOfTime, wallTime } from "../time/zone.ts"
const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/

export function minutesOf(text: string): number | undefined {
  const match = CLOCK.exec(text.trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined
}

export function parseQuiet(text: string): { from: number; to: number } | undefined {
  const [from, to, more] = text.split("-").map(minutesOf)
  return from === undefined || to === undefined || more !== undefined || from === to ? undefined : { from, to }
}

/** The window may cross midnight. Its end is not part of it. */
export function isQuiet(quiet: string | undefined, at: Date): boolean {
  const window = quiet === undefined ? undefined : parseQuiet(quiet)
  if (!window) return false
  const clock = wallOf(at, configZone())
  const now = clock.h * 60 + clock.min
  return window.from < window.to ? now >= window.from && now < window.to : now >= window.from || now < window.to
}

/** The latest time `at` has struck, today or yesterday. */
export function lastStrike(at: string, now: Date): Date {
  const minutes = minutesOf(at)!
  const today = wallOf(now, configZone())
  const struck = (days: number) => instantOf(wallOfTime(wallTime({ ...today, d: today.d + days, h: Math.floor(minutes / 60), min: minutes % 60, s: 0, ms: 0 })), configZone())
  const strike = struck(0)
  return strike > now ? struck(-1) : strike
}
