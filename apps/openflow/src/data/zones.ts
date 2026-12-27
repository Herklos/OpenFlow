// Time zones as the page names them. Pure, except for what the browser knows of zones.
export const zoneNames = (): string[] => {
  try { return [...Intl.supportedValuesOf("timeZone"), "UTC"] } catch { return [] }
}

export const browserZone = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone

const shown = (zone: string, at: Date, options: Intl.DateTimeFormatOptions): string | undefined => {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options }).format(at) } catch { return }
}

/** `14:05 on Monday`, or nothing when there is no such zone. */
export function clockIn(zone: string, now: Date): string | undefined {
  const time = zone && shown(zone, now, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  return time ? `${time} on ${shown(zone, now, { weekday: "long" })}` : undefined
}

/** Two names can be one clock. They are the same when they agree now and half a year from now. */
export function sameClock(a: string, b: string, now: Date): boolean {
  if (a === b) return true
  const at = (zone: string) => [now, new Date(now.getTime() + 182 * 86_400_000)].map((when) => shown(zone, when, { dateStyle: "short", timeStyle: "short" })).join()
  return at(a) === at(b)
}
