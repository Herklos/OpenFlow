import { useCallback, useEffect, useRef, useState } from "react"
import { fitView, zoomAt, type Box, type View } from "../model/layout.ts"

type Size = { width: number; height: number }

/** Drag to pan, pinch or ctrl+wheel to zoom, arrows and +, -, 0 from the keyboard. */
export function usePanZoom(content: Size, floor: number, keep?: Box) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [frame, setFrame] = useState<Size>({ width: 0, height: 0 })
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
  const touched = useRef(false)
  const fit = useCallback(() => {
    touched.current = false
    setView(fitView(content, frame, floor))
  }, [content.width, content.height, frame.width, frame.height, floor])
  useEffect(() => { if (!touched.current) fit() }, [fit])
  const zoom = useCallback((factor: number) => {
    touched.current = true
    setView((v) => zoomAt(v, factor, { x: frame.width / 2, y: frame.height / 2 }))
  }, [frame.width, frame.height])
  /** Pans just far enough to show a node that got keyboard focus. */
  const reveal = useCallback((box: Box) => {
    setView((v) => {
      const shift = (start: number, size: number, room: number) => (start < 8 ? 8 - start : start + size > room - 8 ? room - 8 - start - size : 0)
      const dx = shift(box.x * v.scale + v.x, box.width * v.scale, frame.width)
      const dy = shift(box.y * v.scale + v.y, box.height * v.scale, frame.height)
      return dx || dy ? { ...v, x: v.x + dx, y: v.y + dy } : v
    })
  }, [frame.width, frame.height])

  // The picked node stays in sight when the frame changes size or the graph is fitted again.
  useEffect(() => { if (keep && frame.width) reveal(keep) }, [keep?.id, keep?.x, keep?.y, reveal, fit])

  useEffect(() => {
    if (!node) return
    const measure = () => setFrame({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    const pointers = new Map<number, { x: number; y: number }>()
    let travel = 0
    const local = (x: number, y: number) => { const r = node.getBoundingClientRect(); return { x: x - r.left, y: y - r.top } }
    const down = (e: PointerEvent) => {
      if ((e.target as Element).closest("[data-controls]")) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 1) travel = 0
    }
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const next = { x: e.clientX, y: e.clientY }
      const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1]
      travel += Math.abs(next.x - prev.x) + Math.abs(next.y - prev.y)
      pointers.set(e.pointerId, next)
      if (travel < 6 && !other) return
      touched.current = true
      // Capture only once it is a drag, so a plain click still reaches the node.
      if (!node.hasPointerCapture(e.pointerId)) node.setPointerCapture(e.pointerId)
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y)
        const after = Math.hypot(next.x - other.x, next.y - other.y)
        if (before) setView((v) => zoomAt(v, after / before, local((next.x + other.x) / 2, (next.y + other.y) / 2)))
      } else setView((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }))
    }
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId) }
    const click = (e: MouseEvent) => { if (travel >= 6) { e.stopPropagation(); e.preventDefault() } travel = 0 }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      touched.current = true
      if (e.ctrlKey || e.metaKey) setView((v) => zoomAt(v, Math.exp(-e.deltaY / 200), local(e.clientX, e.clientY)))
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
    }
    const key = (e: KeyboardEvent) => {
      const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }
      const by = step[e.key]
      if (by) { touched.current = true; setView((v) => ({ ...v, x: v.x + by[0], y: v.y + by[1] })) }
      else if (e.key === "+" || e.key === "=") { touched.current = true; setView((v) => zoomAt(v, 1.2, { x: node.clientWidth / 2, y: node.clientHeight / 2 })) }
      else if (e.key === "-") { touched.current = true; setView((v) => zoomAt(v, 1 / 1.2, { x: node.clientWidth / 2, y: node.clientHeight / 2 })) }
      else if (e.key === "0") { touched.current = false; setView(fitView(content, { width: node.clientWidth, height: node.clientHeight }, floor)) }
      else return
      e.preventDefault()
    }
    // Focusing a node off screen must not scroll the frame; reveal() pans instead.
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
  }, [node, content.width, content.height, floor])

  return { ref: setNode, view, fit, zoom, reveal }
}
