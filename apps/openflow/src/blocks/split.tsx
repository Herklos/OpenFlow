// A list and what is picked in it: side by side from 900 px, one after the other below that (docs/UI.md).
import { useEffect, useRef, type ReactNode } from "react"
import { useViewport } from "../../../openboard/src/theme"
import "../styles/domains.css"

/** Whether both sides show. A caller that picks a default item does so only when they do. */
export function useSplitWide(): boolean {
  return useViewport().width >= 900
}

export function Split({ label, list, detail, onBack }: { label: string; list: ReactNode; detail: ReactNode | null; onBack: () => void }) {
  const wide = useSplitWide()
  const open = detail !== null && detail !== undefined && detail !== false
  const alone = !wide && open
  const back = useRef<HTMLButtonElement>(null)
  const from = useRef<HTMLElement | null>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const was = useRef(false)
  useEffect(() => {
    if (alone && !was.current) back.current?.focus()
    else if (!alone && was.current && !open) {
      // Back to what opened it, or to the first thing in the list when that is gone.
      const target = from.current?.isConnected ? from.current : listBox.current?.querySelector<HTMLElement>('[aria-current="true"], a, button')
      target?.focus()
    }
    was.current = alone
  }, [alone, open])
  return (
    <div className={`of-split-view${alone ? " alone" : ""}`}>
      <div ref={listBox} className="list" role="region" aria-label={label} hidden={alone} onFocus={(e) => { from.current = e.target as HTMLElement }} onClickCapture={(e) => { from.current = (e.target as HTMLElement).closest<HTMLElement>("a, button, [tabindex]") }}>
        {list}
      </div>
      {wide || open ? (
        <div className="detail">
          {alone ? <button ref={back} type="button" className="of-btn quiet back" onClick={onBack}>Back</button> : null}
          {detail}
        </div>
      ) : null}
    </div>
  )
}
