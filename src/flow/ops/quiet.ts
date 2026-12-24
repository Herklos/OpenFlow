// Times of day in config.yaml: `at: "08:00"` and `quiet: "22:00-07:00"`, both in the host's time zone.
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
  const now = at.getHours() * 60 + at.getMinutes()
  return window.from < window.to ? now >= window.from && now < window.to : now >= window.from || now < window.to
}

/** The latest time `at` has struck, today or yesterday. */
export function lastStrike(at: string, now: Date): Date {
  const minutes = minutesOf(at)!
  const strike = new Date(now)
  strike.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  if (strike > now) strike.setDate(strike.getDate() - 1)
  return strike
}
