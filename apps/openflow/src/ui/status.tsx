import type { ReactNode } from "react"
import { statusLook } from "../model/status.ts"

const SHAPES: Record<string, ReactNode> = {
  running: <circle cx="6" cy="6" r="3.6" fill="currentColor" />,
  retrying: <path d="M10 6a4 4 0 1 1-1.4-3M9 1v2.4H6.6" />,
  waiting: <><rect x="1" y="1" width="10" height="10" rx="2.4" fill="currentColor" stroke="none" /><path d="M4.4 4.6a1.6 1.6 0 1 1 2.3 1.5c-.5.3-.7.6-.7 1M6 8.9v.1" stroke="var(--plate)" strokeWidth="1.3" /></>,
  interrupted: <><path d="M6 1.4 11 10.4H1z" fill="currentColor" /><path d="M6 4.8v2.4M6 8.8v.1" stroke="var(--plate)" strokeWidth="1.3" /></>,
  paused: <path d="M4 2.5v7M8 2.5v7" />,
  succeeded: <path d="M2 6.4 4.8 9 10 3" />,
  failed: <path d="M3 3l6 6M9 3 3 9" />,
  cancelled: <><circle cx="6" cy="6" r="4.2" /><path d="M3 9 9 3" /></>,
  skipped: <path d="M2.5 6h7" />,
  pending: <circle cx="6" cy="6" r="3.4" />,
  queued: <circle cx="6" cy="6" r="3.4" />,
}

/** Status marks: a shape of its own for every state, so colour is never the only cue. */
export function StatusMark({ status, size = 12 }: { status: string; size?: number }) {
  return (
    <svg className={`of-mark st-${status}`} width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SHAPES[status] ?? SHAPES.pending}
    </svg>
  )
}

export function Status({ status, size = 13, label }: { status: string; size?: 12 | 13 | 15; label?: string }) {
  return (
    <span className={`of-status st-${status} s${size}`}>
      <StatusMark status={status} />
      <span>{label ?? statusLook(status).label}</span>
    </span>
  )
}
