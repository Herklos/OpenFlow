// Where the head is: null follows the run, otherwise one moment of its past. Also playback.
import { useCallback, useEffect, useRef, useState } from "react"
import type { Axis } from "./model/axis.ts"
import { eventAt, type Timeline } from "./model/timeline.ts"

export type Cursor = { index: number; time: number } | null

const PLAY_MS = 15_000

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

export function useCursor(key: string, line: Timeline | undefined, axis: Axis | undefined) {
  const [held, setHeld] = useState<{ key: string; cursor: Cursor }>({ key, cursor: null })
  const [playing, setPlaying] = useState(false)
  const cursor = held.key === key ? held.cursor : null
  const latest = useRef({ line, axis, cursor })
  latest.current = { line, axis, cursor }
  const put = useCallback((next: Cursor) => setHeld({ key, cursor: next }), [key])
  useEffect(() => setPlaying(false), [key])

  /** To one event. The last one is now. */
  const toEvent = useCallback((index: number) => {
    const times = latest.current.line?.times
    if (!times) return
    setPlaying(false)
    put(index >= times.length - 1 ? null : { index: Math.max(0, index), time: times[Math.max(0, index)]! })
  }, [put])

  /** To a place on the line, pulled onto an event that is within `snap` of it. */
  const toX = useCallback((x: number, snap: number) => {
    const { line: l, axis: a } = latest.current
    if (!l || !a) return
    setPlaying(false)
    if (x >= 1 - snap) return put(null)
    let time = a.toT(x)
    let index = eventAt(l.times, time)
    const near = [index, index + 1].filter((i) => i < l.times.length).sort((i, j) => Math.abs(a.toX(l.times[i]!) - x) - Math.abs(a.toX(l.times[j]!) - x))[0]!
    if (Math.abs(a.toX(l.times[near]!) - x) <= snap) {
      time = l.times[near]!
      index = eventAt(l.times, time)
    }
    put({ index, time })
  }, [put])

  const step = useCallback((by: number) => {
    const { line: l, cursor: c } = latest.current
    if (l) toEvent((c ? c.index : l.times.length - 1) + by)
  }, [toEvent])

  const live = useCallback(() => { setPlaying(false); put(null) }, [put])
  const toggle = useCallback(() => setPlaying((p) => !p), [])

  useEffect(() => {
    if (!playing) return
    const { line: l, axis: a, cursor: c } = latest.current
    if (!l || !a) return
    let x = c ? a.toX(c.time) : 0
    let before = performance.now()
    let shown = before
    const still = reducedMotion()
    let frame = 0
    const tick = (now: number) => {
      const { line: l2, axis: a2 } = latest.current
      if (!l2 || !a2) return
      x += Math.max(0, now - before) / PLAY_MS
      before = now
      if (x >= 1) {
        setPlaying(false)
        return put(null)
      }
      // With reduced motion the head jumps from event to event, a few times a second.
      if (!still || now - shown >= 500) {
        shown = now
        const index = eventAt(l2.times, a2.toT(x))
        put({ index, time: still ? l2.times[index]! : a2.toT(x) })
      }
      frame = requestAnimationFrame(tick)
    }
    const index = eventAt(l.times, a.toT(x))
    put({ index, time: a.toT(x) })
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, put])

  return { cursor, playing, toEvent, toX, step, live, toggle }
}

export type Controls = ReturnType<typeof useCursor>
