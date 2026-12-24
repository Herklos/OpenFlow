// Where edge labels go: only where they fit on their own stretch of track, clear of stops and of each other.
import type { Direction, Layout, Route } from "./layout.ts"

export type Label = { id: string; x: number; y: number; vertical: boolean }
type Rect = { x: number; y: number; w: number; h: number }

export const LABEL_H = 20
export const labelWidth = (text: string): number => Math.ceil(text.length * 6.4) + 14

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const labelSpot = (route: Route, direction: Direction): Label => ({ id: route.id, x: route.label.x, y: route.label.y, vertical: direction === "tb" && route.loop })

export function placeLabels(layout: Layout, text: (id: string) => string): Label[] {
  const taken: Rect[] = layout.boxes.map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }))
  const placed: Label[] = []
  for (const route of layout.routes) {
    const words = text(route.id)
    if (!words) continue
    const spot = labelSpot(route, layout.direction)
    const width = labelWidth(words)
    if (!spot.vertical && width > route.room) continue
    const [w, h] = spot.vertical ? [LABEL_H, width] : [width, LABEL_H]
    const rect = { x: spot.x - w / 2, y: spot.y - h / 2, w, h }
    if (taken.some((other) => overlap(rect, other))) continue
    taken.push(rect)
    placed.push(spot)
  }
  return placed
}
