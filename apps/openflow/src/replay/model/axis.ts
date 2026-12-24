// Time on a line. Long stretches with nothing working are squeezed into a marked break, so the work stays visible.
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

const IDLE_MIN = 20_000
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function buildAxis(line: Pick<Timeline, "times" | "working" | "end">): Axis {
  const { times, working, end } = line
  const start = times[0]!
  const gaps: { t0: number; t1: number; working: boolean }[] = []
  for (let i = 0; i < times.length; i++) {
    const t0 = times[i]!
    const t1 = i + 1 < times.length ? times[i + 1]! : end
    if (t1 <= t0) continue
    const last = gaps[gaps.length - 1]
    // Stretches of one kind join up, so a wait that was checked on now and then is still one break.
    if (last && last.working === working[i]) last.t1 = t1
    else gaps.push({ t0, t1, working: working[i]! })
  }
  if (!gaps.length) gaps.push({ t0: start, t1: start + 1, working: true })
  const long = (g: (typeof gaps)[number], over: number) => !g.working && g.t1 - g.t0 > over
  const rest = (over: number) => gaps.reduce((sum, g) => (long(g, over) ? sum : sum + g.t1 - g.t0), 0)
  const threshold = Math.max(IDLE_MIN, rest(IDLE_MIN) * 0.15)
  const work = rest(threshold)
  const squeezed = Math.max(2000, work * 0.07)
  const sized = gaps.map((g) => {
    const idle = long(g, threshold)
    return { ...g, idle, size: idle ? Math.min(g.t1 - g.t0, squeezed) : g.t1 - g.t0 }
  })
  const total = sized.reduce((sum, g) => sum + g.size, 0)
  let at = 0
  const segments = sized.map((g) => {
    const x0 = at / total
    at += g.size
    return { t0: g.t0, t1: g.t1, x0, x1: at / total, idle: g.idle }
  })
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
