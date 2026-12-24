// Time on a line, drawn to scale. Only a really long stretch with nothing working is cut down to a narrow break.
import type { Timeline } from "./timeline.ts"

export type Segment = { t0: number; t1: number; x0: number; x1: number; idle: boolean }
export type Axis = {
  start: number
  end: number
  segments: Segment[]
  breaks: Segment[]
  /** 0 to 1. Never decreasing in time, and `toT` undoes it. */
  toX: (time: number) => number
  toT: (x: number) => number
}

/** A stretch is cut only when it is longer than this and than this share of the run. */
const IDLE_MIN = 60_000
const IDLE_SHARE = 0.25
/** With less activity than this there is nothing to give the width to, so the run stays to scale. */
const BUSY_MIN = 1000
/** Pixels: a break; the least line between two breaks, so their labels stay apart; the least at either end. */
export const BREAK_PX = 28
const BETWEEN_PX = 44
const EDGE_PX = 16

type Gap = { t0: number; t1: number; working: boolean; idle: boolean }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const time = (gaps: Gap[]) => gaps.reduce((sum, g) => sum + g.t1 - g.t0, 0)

function stretches(line: Pick<Timeline, "times" | "working" | "end">): Gap[] {
  const { times, working, end } = line
  const gaps: Gap[] = []
  for (let i = 0; i < times.length; i++) {
    const t0 = times[i]!
    const t1 = i + 1 < times.length ? times[i + 1]! : end
    if (t1 <= t0) continue
    const last = gaps[gaps.length - 1]
    // Stretches of one kind join up, so a wait that was checked on now and then is still one break.
    if (last && last.working === working[i]) last.t1 = t1
    else gaps.push({ t0, t1, working: working[i]!, idle: false })
  }
  if (!gaps.length) gaps.push({ t0: times[0]!, t1: times[0]! + 1, working: true, idle: false })
  const whole = time(gaps)
  for (const g of gaps) g.idle = !g.working && g.t1 - g.t0 > IDLE_MIN && g.t1 - g.t0 > whole * IDLE_SHARE
  if (time(gaps.filter((g) => !g.idle)) < BUSY_MIN) for (const g of gaps) g.idle = false
  return gaps
}

/** Shares `room` among the stretches by their time, none getting less than its least. */
function share(parts: { time: number; least: number }[], room: number): number[] {
  const needed = parts.reduce((sum, p) => sum + p.least, 0)
  const shrink = needed > room * 0.8 ? (room * 0.8) / needed : 1
  const held = new Set<number>()
  for (;;) {
    let left = room
    let total = 0
    parts.forEach((p, i) => {
      if (held.has(i)) left -= p.least * shrink
      else total += p.time
    })
    const widths = parts.map((p, i) => (held.has(i) ? p.least * shrink : (left * p.time) / total))
    const small = widths.findIndex((w, i) => !held.has(i) && w < parts[i]!.least * shrink)
    if (small < 0) return widths
    held.add(small)
  }
}

/** `width` is the line's in pixels: a break is as wide on a phone as on a desk. */
export function buildAxis(line: Pick<Timeline, "times" | "working" | "end">, width = 600): Axis {
  const start = line.times[0]!
  const groups: Gap[][] = []
  for (const g of stretches(line)) {
    const last = groups[groups.length - 1]
    if (last && !g.idle && !last[0]!.idle) last.push(g)
    else groups.push([g])
  }
  const px = 1 / Math.max(width, 1)
  const cuts = groups.filter((g) => g[0]!.idle).length
  const cut = cuts ? Math.min(BREAK_PX * px, 0.5 / cuts) : 0
  const busy = groups.flatMap((g, i) => {
    if (g[0]!.idle) return []
    const between = i > 0 && i < groups.length - 1
    return [{ time: time(g), least: cuts ? (between ? BETWEEN_PX : EDGE_PX) * px : 0 }]
  })
  // A break that ends the line is longer, so the head stands clear of its strokes.
  const tail = cuts && groups[groups.length - 1]![0]!.idle ? Math.min(EDGE_PX * px, cut) : 0
  const widths = share(busy, 1 - cuts * cut - tail)
  let at = 0
  let next = 0
  const segments: Segment[] = []
  for (const [i, group] of groups.entries()) {
    const idle = group[0]!.idle
    const wide = idle ? cut + (i === groups.length - 1 ? tail : 0) : widths[next++]!
    const all = time(group)
    for (const g of group) {
      const x0 = at
      at += (wide * (g.t1 - g.t0)) / all
      segments.push({ t0: g.t0, t1: g.t1, x0, x1: at, idle })
    }
  }
  segments[segments.length - 1]!.x1 = 1
  const find = (value: number, key: "t1" | "x1") => {
    let lo = 0
    let hi = segments.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (segments[mid]![key] < value) lo = mid + 1
      else hi = mid
    }
    return segments[lo]!
  }
  const last = segments[segments.length - 1]!.t1
  return {
    start,
    end: last,
    segments,
    breaks: segments.filter((s) => s.idle),
    toX: (time) => {
      const t = clamp(time, start, last)
      const s = find(t, "t1")
      return s.x0 + ((t - s.t0) / (s.t1 - s.t0)) * (s.x1 - s.x0)
    },
    toT: (x) => {
      const v = clamp(x, 0, 1)
      const s = find(v, "x1")
      return s.t0 + ((v - s.x0) / (s.x1 - s.x0)) * (s.t1 - s.t0)
    },
  }
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600, 43200, 86400, 172800, 604800].map((s) => s * 1000)

/** Round elapsed times to label, at least `apart` of the width from one another and outside the breaks. */
export function ticks(axis: Axis, apart: number): { x: number; elapsed: number }[] {
  const busy = axis.segments.filter((s) => !s.idle)
  const span = busy.reduce((sum, s) => sum + s.x1 - s.x0, 0)
  const time = busy.reduce((sum, s) => sum + s.t1 - s.t0, 0)
  const wanted = span > 0 ? (time * apart) / span : 0
  const step = STEPS.find((s) => s >= wanted) ?? STEPS[STEPS.length - 1]!
  const out = [{ x: 0, elapsed: 0 }]
  for (const s of busy) {
    for (let k = Math.ceil((s.t0 - axis.start) / step); k * step <= s.t1 - axis.start; k++) {
      const x = s.x0 + ((axis.start + k * step - s.t0) / (s.t1 - s.t0)) * (s.x1 - s.x0)
      if (x - out[out.length - 1]!.x >= apart && x <= 1 - apart / 2) out.push({ x, elapsed: k * step })
    }
  }
  return out
}
