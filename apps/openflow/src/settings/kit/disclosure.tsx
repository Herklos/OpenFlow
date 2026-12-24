import { useId, useState, type ReactNode } from "react"

/** A row that opens. `summary` is the button, so it holds no links or controls: those go in `aside`, which stays in sight. */
export function Disclosure({ summary, aside, start = false, children }: { summary: ReactNode; aside?: ReactNode; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start)
  const id = useId()
  return (
    <div className={`of-disc${open ? " open" : ""}`}>
      <button type="button" className="head" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 1.500 7 5 3 8.500" />
        </svg>
        <span className="summary">{summary}</span>
      </button>
      {aside ? <div className="aside">{aside}</div> : null}
      {open ? <div id={id} className="body">{children}</div> : null}
    </div>
  )
}
