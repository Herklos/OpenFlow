import { useEffect, useRef, useState } from "react"
import type { Box } from "../model/layout.ts"
import type { View } from "../model/view.ts"
import type { StageEdit } from "./contract.ts"

export type Drag = { id: string; dx: number; dy: number }
export type Wire = { from: string; x: number; y: number; over?: string }

type Active = { kind: "move" | "wire"; id: string; start: { x: number; y: number }; moved: boolean }

/** Editing with the pointer: drag a stop to place it, drag from its edge to another stop to connect. */
export function useGestures({ edit, view, frame, boxes, offset }: {
  edit?: StageEdit
  view: View
  frame: HTMLElement | null
  boxes: Box[]
  offset: { x: number; y: number }
}) {
  const [active, setActive] = useState<Active | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [wire, setWire] = useState<Wire | null>(null)
  const latest = useRef({ edit, view, frame, boxes, offset })
  latest.current = { edit, view, frame, boxes, offset }
  /** Set when a drag ends, so the click that follows it is ignored. */
  const dragged = useRef(false)
  const begin = (kind: Active["kind"], id: string, e: { clientX: number; clientY: number; button?: number }) => {
    if (!latest.current.edit || e.button) return
    dragged.current = false
    setActive({ kind, id, start: { x: e.clientX, y: e.clientY }, moved: false })
  }
  useEffect(() => {
    if (!active) return
    let moved = false
    const world = (e: PointerEvent) => {
      const rect = latest.current.frame!.getBoundingClientRect()
      const v = latest.current.view
      return { x: (e.clientX - rect.left - v.x) / v.scale, y: (e.clientY - rect.top - v.y) / v.scale }
    }
    const under = (p: { x: number; y: number }) => latest.current.boxes.find((b) => b.id !== active.id && p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height)?.id
    const delta = (e: PointerEvent) => ({ dx: (e.clientX - active.start.x) / latest.current.view.scale, dy: (e.clientY - active.start.y) / latest.current.view.scale })
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - active.start.x, e.clientY - active.start.y) < 6) return
      moved = true
      e.preventDefault()
      if (active.kind === "move") setDrag({ id: active.id, ...delta(e) })
      else {
        const p = world(e)
        setWire({ from: active.id, ...p, over: under(p) })
      }
    }
    const end = (e: PointerEvent) => {
      const { edit: now, boxes: all, offset: shift } = latest.current
      if (moved && e.type === "pointerup" && now) {
        dragged.current = true
        const box = all.find((b) => b.id === active.id)
        if (active.kind === "move" && box) {
          const by = delta(e)
          now.onMove(active.id, Math.round(box.x + by.dx - shift.x), Math.round(box.y + by.dy - shift.y))
        } else if (active.kind === "wire") {
          const target = under(world(e))
          if (target) now.onConnect(active.id, target)
        }
        setTimeout(() => { dragged.current = false }, 0)
      }
      setActive(null)
      setDrag(null)
      setWire(null)
    }
    const cancel = (e: KeyboardEvent) => { if (e.key === "Escape") { moved = false; setActive(null); setDrag(null); setWire(null) } }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    window.addEventListener("keydown", cancel)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      window.removeEventListener("keydown", cancel)
    }
  }, [active])
  return { drag, wire, dragged, startMove: (id: string, e: React.PointerEvent) => begin("move", id, e), startWire: (id: string, e: React.PointerEvent) => begin("wire", id, e) }
}
