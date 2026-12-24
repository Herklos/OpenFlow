import { useEffect, useRef, useState } from "react"
import { Menu } from "./menu"

export function Segmented<T extends string>({ value, options, onChange, label, more }: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
  /** When the strip is too long to show whole, a menu with this name lists everything. */
  more?: string
}) {
  const group = useRef<HTMLDivElement>(null)
  // A long strip scrolls sideways: the chosen one stays in sight.
  useEffect(() => {
    const el = group.current
    const on = el?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!el || !on) return
    const left = on.offsetLeft - el.offsetLeft
    if (left < el.scrollLeft || left + on.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = left - 24
  }, [value, options.length])
  const [long, setLong] = useState(false)
  useEffect(() => {
    const el = group.current
    if (!el || !more) return
    const watch = new ResizeObserver(() => setLong(el.scrollWidth > el.parentElement!.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1))
    watch.observe(el.parentElement!)
    return () => watch.disconnect()
  }, [more, options.length])
  const move = (step: number) => {
    const at = options.findIndex((o) => o.value === value)
    onChange(options[(at + step + options.length) % options.length]!.value)
  }
  const strip = (
    <div ref={group} className="of-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
            if (!step) return
            e.preventDefault()
            move(step)
            requestAnimationFrame(() => group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
  if (!more) return strip
  return (
    <div className="of-strip-row">
      {strip}
      {long ? <Menu label={more} small items={options.map((o) => ({ label: o.label, onSelect: () => onChange(o.value) }))} /> : null}
    </div>
  )
}
