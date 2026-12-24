import type { ReactNode } from "react"
import type { Problem } from "../../../../src/flow/types.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { Button } from "./button"

export function Banner({ tone = "info", children, action }: { tone?: "info" | "waiting" | "failed"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`of-banner ${tone}`} role="status">
      <span>{children}</span>
      {action}
    </div>
  )
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="of-empty">
      <h2 className="of-t s18 w800 c-ink">{title}</h2>
      {body ? <p className="of-t s15 w400 c-ink2">{body}</p> : null}
      {action}
    </div>
  )
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="of-loading" role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <span key={i} />)}
    </div>
  )
}

export function LoadError({ error }: { error: ApiError }) {
  const flow = useFlow()
  const denied = error.status === 401 || error.status === 403
  const message = denied ? "This page has no valid token. Open the address that openflow web printed." : error.next ? `${error.message} ${error.next}` : error.message
  return (
    <div className="of-banner failed" role="alert">
      <span>{denied ? "Not signed in. " : "Could not load this. "}{message}</span>
      <Button small onPress={flow.refresh}>Try again</Button>
    </div>
  )
}

export function Problems({ problems }: { problems: Problem[] }) {
  if (!problems.length) return null
  return (
    <ul className="of-problems" aria-label="Problems">
      {problems.map((p, i) => (
        <li key={i} className={p.severity}>
          <span className="of-t s13 w600 c-ink">{p.severity === "error" ? "Error" : "Warning"} {p.path ? `at ${p.path}` : "in the file"}</span>
          <span className="of-t s13 w400 c-ink2">{p.message}</span>
        </li>
      ))}
    </ul>
  )
}
