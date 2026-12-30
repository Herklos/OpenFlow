import { useCallback, useEffect, useRef, useState } from "react"
import { fitStage, LEGIBLE, MIN_SCALE, zoomAt, type Inset, type View } from "../model/view.ts"

type Size = { width: number; height: number }
type Spot = { x: number; y: number; width: number; height: number }

/**
 * Drag to pan, pinch or ctrl+wheel to zoom, +, - and 0 from the keyboard. The view fits itself until the person
 * moves it. `hold` keeps it still while the drawing changes under an editor.
 */
export function usePanZoom(content: Size, focus: Spot | undefined, inset: Inset, hold: boolean) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [frame, setFrame] = useState<Size>({ width: 0, height: 0 })
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
  const touched = useRef(false)
  const fitted = useRef(false)
  /** Asked to see it whole: it then stays whole, small as that may be, until the person zooms or moves. */
  const whole = useRef(false)
  const latest = useRef({ content, focus, inset, frame })
  latest.current = { content, focus, inset, frame }
  const fit = useCallback(() => {
    const now = latest.current
    if (!now.frame.width || !now.content.width) return
    fitted.current = true
    touched.current = false
    setView(fitStage(now.content, now.frame, now.focus, now.inset, whole.current ? MIN_SCALE : LEGIBLE))
  }, [])
  const fitAll = useCallback(() => {
    whole.current = true
    fit()
  }, [fit])
  // While editing, a stop that moves must not take the camera with it.
  const at = hold ? "" : `${focus?.x} ${focus?.y}`
  useEffect(() => { if (!touched.current) fit() }, [fit, frame.width, frame.height, inset.right, inset.bottom])
  useEffect(() => { if (!touched.current && at) fit() }, [fit, at])
  useEffect(() => { if (!touched.current && !(hold && fitted.current)) fit() }, [fit, content.width, content.height, hold])
  const zoom = useCallback((factor: number) => {
    touched.current = true
    whole.current = false
    const { frame: f, inset: i } = latest.current
    setView((v) => zoomAt(v, factor, { x: (f.width - (i.right ?? 0)) / 2, y: (f.height - (i.bottom ?? 0)) / 2 }))
  }, [])
  /** Pans just far enough to show a stop, with room around it for its + and above the zoom buttons. */
  const reveal = useCallback((box: Spot) => {
    const { frame: f, inset: i } = latest.current
    if (!f.width) return
    setView((v) => {
      // A stop too large for the frame shows its start.
      const shift = (start: number, size: number, room: number, before: number, after: number) => (start < before ? before - start : start + size > room - after ? Math.max(before - start, room - after - start - size) : 0)
      const dx = shift(box.x * v.scale + v.x, box.width * v.scale, f.width - (i.right ?? 0), 24, 32)
      const dy = shift(box.y * v.scale + v.y, box.height * v.scale, f.height - (i.bottom ?? 0), 24, 64)
      return dx || dy ? { ...v, x: v.x + dx, y: v.y + dy } : v
    })
  }, [])
  /** Moves the camera by a change in drawing coordinates, so stops stay where they are on screen. */
  const nudge = useCallback((dx: number, dy: number) => setView((v) => ({ ...v, x: v.x - dx * v.scale, y: v.y - dy * v.scale })), [])

  useEffect(() => {
    if (!node) return
    const measure = () => setFrame({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    const pointers = new Map<number, { x: number; y: number }>()
    let travel = 0
    const move2 = (next: (v: View) => View) => { touched.current = true; whole.current = false; setView(next) }
    const local = (x: number, y: number) => { const r = node.getBoundingClientRect(); return { x: x - r.left, y: y - r.top } }
    const down = (e: PointerEvent) => {
      travel = 0
      // Controls, and stops being edited, keep their own pointer.
      if ((e.target as Element).closest("[data-controls], [data-grab]")) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const next = { x: e.clientX, y: e.clientY }
      const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1]
      travel += Math.abs(next.x - prev.x) + Math.abs(next.y - prev.y)
      pointers.set(e.pointerId, next)
      if (travel < 6 && !other) return
      // Capture only once it is a drag, so a plain click still reaches what was clicked.
      if (!node.hasPointerCapture(e.pointerId)) node.setPointerCapture(e.pointerId)
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y)
        const after = Math.hypot(next.x - other.x, next.y - other.y)
        if (before) move2((v) => zoomAt(v, after / before, local((next.x + other.x) / 2, (next.y + other.y) / 2)))
      } else move2((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }))
    }
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId) }
    const click = (e: MouseEvent) => { if (travel >= 6) { e.stopPropagation(); e.preventDefault() } travel = 0 }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) move2((v) => zoomAt(v, Math.exp(-e.deltaY / 200), local(e.clientX, e.clientY)))
      else move2((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
    }
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || (e.target as Element).closest("[data-controls]")) return
      const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }
      // The plain arrows walk from stop to stop.
      const by = e.shiftKey ? step[e.key] : undefined
      const centre = { x: node.clientWidth / 2, y: node.clientHeight / 2 }
      if (by) move2((v) => ({ ...v, x: v.x + by[0], y: v.y + by[1] }))
      else if (e.key === "+" || e.key === "=") move2((v) => zoomAt(v, 1.2, centre))
      else if (e.key === "-") move2((v) => zoomAt(v, 1 / 1.2, centre))
      else if (e.key === "0") fitAll()
      else return
      e.preventDefault()
    }
    // Focusing a stop off screen must not scroll the frame; reveal() pans instead.
    const unscroll = () => { node.scrollLeft = 0; node.scrollTop = 0 }
    node.addEventListener("pointerdown", down)
    node.addEventListener("pointermove", move)
    node.addEventListener("pointerup", up)
    node.addEventListener("pointercancel", up)
    node.addEventListener("click", click, true)
    node.addEventListener("wheel", wheel, { passive: false })
    node.addEventListener("keydown", key)
    node.addEventListener("scroll", unscroll)
    return () => {
      observer.disconnect()
      node.removeEventListener("pointerdown", down)
      node.removeEventListener("pointermove", move)
      node.removeEventListener("pointerup", up)
      node.removeEventListener("pointercancel", up)
      node.removeEventListener("click", click, true)
      node.removeEventListener("wheel", wheel)
      node.removeEventListener("keydown", key)
      node.removeEventListener("scroll", unscroll)
    }
  }, [node, fitAll])

  return { ref: setNode, node, frame, view, fitAll, zoom, reveal, nudge }
}
