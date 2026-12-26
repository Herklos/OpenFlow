import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

export type MenuItem = { label: string; hint?: string; onSelect: () => void; disabled?: boolean; danger?: boolean }

export function Menu({ label, items, children, kind = "default", small }: {
  label: string
  items: MenuItem[]
  children?: ReactNode
  kind?: "primary" | "default" | "quiet"
  small?: boolean
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  // Placed in the window, so that no list that scrolls cuts it off.
  const [place, setPlace] = useState<CSSProperties>({})
  const entries = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])]
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus()
  }
  useEffect(() => {
    if (!open) return
    entries()[0]?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const moved = (e: Event) => { if (!root.current?.querySelector('[role="menu"]')?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("pointerdown", away, true)
    document.addEventListener("scroll", moved, true)
    window.addEventListener("resize", moved)
    return () => {
      document.removeEventListener("pointerdown", away, true)
      document.removeEventListener("scroll", moved, true)
      window.removeEventListener("resize", moved)
    }
  }, [open])
  const toggle = () => {
    const box = root.current?.getBoundingClientRect()
    if (box) {
      const [width, height] = [document.documentElement.clientWidth, window.innerHeight]
      const up = box.bottom > height * 0.6
      setPlace({
        ...(up ? { bottom: height - box.top + 4 } : { top: box.bottom + 4 }),
        ...(box.left > width * 0.5 ? { right: Math.max(8, width - box.right) } : { left: Math.max(8, Math.min(box.left, width - 328)) }),
        maxHeight: Math.min(height * 0.6, (up ? box.top : height - box.bottom) - 12),
      })
    }
    setOpen(!open)
  }
  return (
    <span
      className="of-menu"
      ref={root}
      onKeyDown={(e) => {
        if (!open) return
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); return }
        if (e.key === "Tab") { setOpen(false); return }
        const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
        if (!step) return
        e.preventDefault()
        const list = entries()
        const at = list.indexOf(document.activeElement as HTMLButtonElement)
        list[(at + step + list.length) % list.length]?.focus()
      }}
    >
      <button type="button" className={`of-btn ${kind}${small ? " small" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label={children ? undefined : label} onClick={toggle}>
        {children ?? label}
      </button>
      {open ? (
        <span role="menu" aria-label={label} className="of-menu-list" style={place}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} className={item.danger ? "danger" : undefined} onClick={() => { close(true); item.onSelect() }}>
              <span>{item.label}</span>
              {item.hint ? <span className="hint">{item.hint}</span> : null}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  )
}
