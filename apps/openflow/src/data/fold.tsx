import { useEffect, useRef, useState, type ReactNode } from "react"

/** Tall content is cut at `height` with Show all under it, so what follows stays within reach. */
export function Fold({ children, height = 240 }: { children: ReactNode; height?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const inner = box.current?.firstElementChild
    if (!inner) return
    // A few lines over is not worth a button.
    const measure = () => setTall(inner.scrollHeight > height + 40)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(inner)
    return () => watch.disconnect()
  }, [height])
  const cut = tall && !open
  return (
    <div className="of-fold">
      <div ref={box} className={cut ? "of-fold-box cut" : "of-fold-box"} style={cut ? { maxHeight: height } : undefined} onFocus={cut ? () => setOpen(true) : undefined}>
        <div>{children}</div>
      </div>
      {tall ? <button type="button" className="of-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show all"}</button> : null}
    </div>
  )
}
