import { useEffect, useRef, useState, type ReactNode } from "react"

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
  const [up, setUp] = useState(false)
  const [right, setRight] = useState(false)
  const entries = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])]
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus()
  }
  useEffect(() => {
    if (!open) return
    entries()[0]?.focus()
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("pointerdown", away, true)
    return () => document.removeEventListener("pointerdown", away, true)
  }, [open])
  const toggle = () => {
    const box = root.current?.getBoundingClientRect()
    if (box) {
      setUp(box.bottom > window.innerHeight * 0.6)
      setRight(box.left > window.innerWidth * 0.5)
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
        <span role="menu" aria-label={label} className={`of-menu-list${up ? " up" : ""}${right ? " right" : ""}`}>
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
