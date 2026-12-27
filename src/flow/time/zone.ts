// Time zones: the clock of a place and the moment it stands for. The web editor bundles this with the expression functions.
import { closest } from "../def/functions/suggest.ts"

export type Wall = { y: number; m: number; d: number; h: number; min: number; s: number; ms: number }

/** The zone of a scope, under a key no expression can read. */
export const ZONE: unique symbol = Symbol("openflow.zone")

let project: string | undefined
let held: { zone: string | undefined } | undefined

/** Every process reads the config first: its zone holds wherever no run or domain says another. */
export function setZone(zone: string | undefined): void {
  project = zone
}

/** `timezone:` of the config; the daily caps and quiet hours go by this one. Undefined: the machine's. */
export const configZone = (): string | undefined => project

export const currentZone = (): string | undefined => (held ? held.zone : project)

export const zoneOf = (scope: object): string | undefined => (scope as { [ZONE]?: string })[ZONE] ?? currentZone()

/** For what is read for one domain. `read` must not wait. */
export function inZone<T>(zone: string | undefined, read: () => T): T {
  const before = held
  held = { zone: zone ?? project }
  try { return read() } finally { held = before }
}

export const machineZone = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone

export function isZone(name: string): boolean {
  // Intl also takes offsets such as +01:00, which know no daylight saving.
  if (!/^[A-Za-z]/.test(name)) return false
  try { return !!new Intl.DateTimeFormat("en-US", { timeZone: name }) } catch { return false }
}

export function zoneProblem(name: string): string {
  const all = [...Intl.supportedValuesOf("timeZone"), "UTC"]
  const wanted = name.toLowerCase().replace(/ /g, "_")
  const city = all.find((zone) => zone.toLowerCase().endsWith(`/${wanted}`))
  const near = city ?? closest(name, all)!.name
  return `"${name.slice(0, 40)}" is not a time zone: did you mean "${near}"?`
}

const formats = new Map<string, Intl.DateTimeFormat>()

/** Milliseconds since 1970 of a clock reading taken as if it were UTC. */
export function wallTime({ y, m, d, h, min, s, ms }: Wall): number {
  const date = new Date(0)
  date.setUTCFullYear(y, m - 1, d)
  date.setUTCHours(h, min, s, ms)
  return date.getTime()
}

export function wallOfTime(time: number): Wall {
  const at = new Date(time)
  return { y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate(), h: at.getUTCHours(), min: at.getUTCMinutes(), s: at.getUTCSeconds(), ms: at.getUTCMilliseconds() }
}

/** What the clock shows in `zone` at this moment. */
export function wallOf(at: Date, zone: string | undefined): Wall {
  if (zone === undefined) return { y: at.getFullYear(), m: at.getMonth() + 1, d: at.getDate(), h: at.getHours(), min: at.getMinutes(), s: at.getSeconds(), ms: at.getMilliseconds() }
  let format = formats.get(zone)
  if (!format) formats.set(zone, (format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })))
  const p = Object.fromEntries(format.formatToParts(at).map((one) => [one.type, Number(one.value)]))
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour!, min: p.minute!, s: p.second!, ms: at.getUTCMilliseconds() }
}

/** How far the clock of `zone` is ahead of UTC at this moment, in minutes. */
export const offsetMinutes = (at: Date, zone: string | undefined): number =>
  zone === undefined ? -at.getTimezoneOffset() : Math.round((wallTime(wallOf(at, zone)) - at.getTime()) / 60_000)

/**
 * The moment the clock of `zone` shows `wall`. A time the clocks jump over is the one as long after the jump
 * (02:30 becomes 03:30); of a time they show twice, the first.
 */
export function instantOf(wall: Wall, zone: string | undefined): Date {
  if (zone === undefined) {
    const date = new Date(2000, 0, 1)
    date.setFullYear(wall.y, wall.m - 1, wall.d)
    date.setHours(wall.h, wall.min, wall.s, wall.ms)
    return date
  }
  const time = wallTime(wall)
  const before = offsetMinutes(new Date(time - 86_400_000), zone)
  const after = offsetMinutes(new Date(time + 86_400_000), zone)
  const fits = [before, after].map((offset) => time - offset * 60_000).filter((at, i) => offsetMinutes(new Date(at), zone) === [before, after][i])
  return new Date(fits.length ? Math.min(...fits) : time - before * 60_000)
}

/** The first moment of the day that is `days` after the one `at` falls on. */
export function dayStart(at: Date, zone: string | undefined, days = 0): Date {
  const { y, m, d } = wallOf(at, zone)
  return instantOf(wallOfTime(wallTime({ y, m, d: d + days, h: 0, min: 0, s: 0, ms: 0 })), zone)
}
