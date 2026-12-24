// "What should the new step do?", opened next to the + that was pressed.
import { useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import type { NodeType } from "../../../../../src/flow/types.ts"
import { KindList } from "./dialogs"

/** The button pressed, and where it was: a + on the track may be gone by the time the list closes. */
export type Anchor = { element: HTMLElement; rect: DOMRect }

const GAP = 8

export function AddPopover({ title, anchor, onPick, onClose }: { title: string; anchor: Anchor; onPick: (type: NodeType) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef(onClose)
  latest.current = onClose
  const items = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
  const refocus = () => {
    const { element } = anchor
    const label = element.getAttribute("aria-label")
    const now = element.isConnected ? element : label ? document.querySelector<HTMLElement>(`[aria-label=${JSON.stringify(label)}]`) : null
    now?.focus()
  }
  const close = () => { refocus(); latest.current() }

  useLayoutEffect(() => {
    const panel = box.current!
    const { rect } = anchor
    const { width, height } = panel.getBoundingClientRect()
    // Beside the button, on whichever side has room, and never off the screen.
    const right = rect.right + GAP
    const left = right + width + GAP <= window.innerWidth ? right : rect.left - GAP - width
    panel.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP))}px`
    panel.style.top = `${Math.max(GAP, Math.min(rect.top - GAP, window.innerHeight - height - GAP))}px`
    items()[0]?.focus()
    const away = (e: Event) => { if (!panel.contains(e.target as Node)) close() }
    const resize = () => close()
    document.addEventListener("pointerdown", away, true)
    document.addEventListener("wheel", away, true)
    window.addEventListener("resize", resize)
    return () => {
      document.removeEventListener("pointerdown", away, true)
      document.removeEventListener("wheel", away, true)
      window.removeEventListener("resize", resize)
    }
  }, [anchor])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); close(); return }
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : undefined
    if (next === undefined) return
    e.preventDefault()
    list[(next + list.length) % list.length]?.focus()
  }

  return createPortal(
    <div ref={box} className="of-ed-pop" role="dialog" aria-label={title} onKeyDown={onKeyDown}>
      <p>{title}</p>
      <KindList menu onPick={onPick} />
    </div>,
    document.body,
  )
}
