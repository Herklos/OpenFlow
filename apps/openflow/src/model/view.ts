// The stage's camera: scale and offset of the drawing inside its frame.
export type View = { x: number; y: number; scale: number }
export type Size = { width: number; height: number }
export type Inset = { right?: number; bottom?: number }
export const MIN_SCALE = 0.25
export const MAX_SCALE = 2
/** Below this, stop text is too small to read: the stage pans instead of shrinking further. */
export const LEGIBLE = 0.8
const FIT_MARGIN = 24

/** Scale and offset that show the graph. Never shrinks below a readable size: the person pans instead. */
export function fitView(size: Size, frame: Size, floor = 0.55): View {
  if (!size.width || !size.height || !frame.width || !frame.height) return { x: 0, y: 0, scale: 1 }
  const scale = Math.max(floor, Math.min(1, frame.width / size.width, frame.height / size.height))
  const x = (frame.width - size.width * scale) / 2
  const y = (frame.height - size.height * scale) / 2
  return { scale, x: Math.max(0, x), y: Math.max(0, y) }
}

/**
 * Fits the graph into the part of the frame nothing covers. When it would be too small to read, it starts at a
 * readable scale with `focus` (the active stop, or the first) in view.
 */
export function fitStage(size: Size, frame: Size, focus?: { x: number; y: number; width: number; height: number }, inset: Inset = {}, floor = LEGIBLE): View {
  const room = { width: Math.max(0, frame.width - (inset.right ?? 0)), height: Math.max(0, frame.height - (inset.bottom ?? 0)) }
  const view = fitView(size, room, floor)
  if (!focus || !room.width || !room.height) return view
  const place = (content: number, space: number, start: number, length: number, centred: number) => {
    if (content <= space) return centred
    // Show the flow from its beginning. Move on only as far as it takes to have the focus in sight, a third in.
    if ((start + length) * view.scale + FIT_MARGIN <= space) return 0
    const wanted = space / 3 - (start + length / 2) * view.scale
    return Math.min(0, Math.max(space - content, wanted))
  }
  return {
    scale: view.scale,
    x: place(size.width * view.scale, room.width, focus.x, focus.width, view.x),
    y: place(size.height * view.scale, room.height, focus.y, focus.height, view.y),
  }
}

/** How many stops are cut off or out of sight. */
export function outOfSight(boxes: { x: number; y: number; width: number; height: number }[], view: View, frame: Size, inset: Inset = {}): number {
  if (!frame.width || !frame.height) return 0
  const [right, bottom] = [frame.width - (inset.right ?? 0) + 1, frame.height - (inset.bottom ?? 0) + 1]
  return boxes.filter((b) => {
    const [x, y] = [b.x * view.scale + view.x, b.y * view.scale + view.y]
    return x < -1 || y < -1 || x + b.width * view.scale > right || y + b.height * view.scale > bottom
  }).length
}

/** Zoom while keeping the frame point `at` still. */
export function zoomAt(view: View, factor: number, at: { x: number; y: number }): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor))
  const k = scale / view.scale
  return { scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }
}
