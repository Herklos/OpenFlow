// Press and drag on the plot: the head goes where the pointer is.
import type { PointerEvent as ReactPointerEvent } from "react"

export function scrub(toX: (x: number, snap: number) => void) {
  const at = (e: ReactPointerEvent<Element>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width <= 0) return
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    toX(x, (e.pointerType === "touch" ? 10 : 5) / box.width)
  }
  return {
    onPointerDown: (e: ReactPointerEvent<Element>) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      at(e)
    },
    onPointerMove: (e: ReactPointerEvent<Element>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e)
    },
  }
}

export const pct = (x: number) => `${(x * 100).toFixed(3)}%`
