import { useEffect, useRef, useState } from "react"
import { Link } from "expo-router"
import type { RunState } from "../../../../src/flow/types.ts"
import type { RunSummary } from "../../../../src/flow/web/contract.ts"
import { useFlowTitles, useRunStates } from "../api/use-graphs.ts"
import { useNow } from "../api/use-now.ts"
import { Strip } from "../graph/strip"
import { ago, elapsed } from "../model/format.ts"
import { byDay, clock } from "../model/groups.ts"
import { nodeTitle } from "../model/node-text.ts"
import { isLive } from "../model/status.ts"
import { Status } from "../ui/status"

/** Where a run is, or why it stopped. */
export function runPlace(run: RunSummary, state: RunState | undefined): string {
  const named = (id: string) => { const node = state?.def.nodes.find((n) => n.id === id); return node ? nodeTitle(node) : id }
  if (run.error) return `${run.error.node ? `${named(run.error.node)}: ` : ""}${run.error.message}`
  if (run.status === "queued" && run.waits_for) return "Behind another run about the same"
  return run.active.map(named).join(", ")
}

/** Rows ask for their strip once they are near the screen. */
function useSeen(): [(node: HTMLElement | null) => void, boolean] {
  const [seen, setSeen] = useState(false)
  const observer = useRef<IntersectionObserver | null>(null)
  useEffect(() => () => observer.current?.disconnect(), [])
  return [(node) => {
    observer.current?.disconnect()
    if (!node || seen) return
    if (typeof IntersectionObserver === "undefined") return setSeen(true)
    observer.current = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true) }, { rootMargin: "300px" })
    observer.current.observe(node)
  }, seen]
}

function Line({ run, now, showFlow, flowTitle }: { run: RunSummary; now: number; showFlow: boolean; flowTitle?: string }) {
  const [ref, seen] = useSeen()
  const state = useRunStates(seen ? [run] : [])[run.id]
  const title = run.title ?? (showFlow ? flowTitle ?? state?.def.title ?? run.flow : run.id)
  const place = runPlace(run, state)
  return (
    <li ref={ref}>
      <Link href={`/run?id=${encodeURIComponent(run.id)}`} className="of-run">
        <Status status={run.status} />
        <span className="name">
          <span className="title">{title}</span>
          {showFlow && title !== run.flow ? <span className="sub">{run.flow}</span> : null}
        </span>
        <span className="strip">{state ? <Strip def={state.def} run={state} width={200} /> : null}</span>
        <span className={run.error ? "place failed" : "place"}>{place}</span>
        <span className="when" title={new Date(run.created_at).toLocaleString("en-GB")}>{showFlow ? clock(run.created_at) : ago(run.created_at, now)}</span>
        <span className="time">{run.started_at ? elapsed(run.first_started_at ?? run.started_at, run.ended_at, now) : ""}</span>
      </Link>
    </li>
  )
}

export function RunTable({ runs, showFlow = true }: { runs: RunSummary[]; showFlow?: boolean }) {
  const now = useNow(runs.some((r) => isLive(r.status)))
  const titles = useFlowTitles()
  return (
    <div className="of-days">
      {byDay(runs, now).map((group) => (
        <section key={group.day} aria-label={group.day}>
          <h2 className="of-day">{group.day}</h2>
          <ul className="of-list">
            {group.runs.map((run) => <Line key={run.id} run={run} now={now} showFlow={showFlow} flowTitle={titles[run.flow]} />)}
          </ul>
        </section>
      ))}
    </div>
  )
}
