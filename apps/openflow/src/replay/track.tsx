// The combined line: one track for the whole run, lit where work ran, filled where it waited for someone.
import { memo } from "react"
import type { Axis } from "./model/axis.ts"
import type { Timeline } from "./model/timeline.ts"
import { span } from "./model/words.ts"
import { pct } from "./pointer.ts"

type Run = { from: number; to: number }

/** Bars of one kind, joined where they touch, so a long history stays a few elements. */
function joined(line: Timeline, axis: Axis, end: number, kind: "work" | "wait" | "now"): Run[] {
  const runs: Run[] = []
  for (const lane of line.lanes) {
    for (const bar of lane.bars) {
      const held = () => lane.bars.some((w) => w.kind === "wait" && w.open && w.visit === bar.visit && w.index === bar.index)
      const match = kind === "wait" ? bar.kind === "wait" : bar.kind === "attempt" && (kind === "work" || (bar.open && !held()))
      if (match) runs.push({ from: axis.toX(bar.start), to: axis.toX(bar.open ? end : bar.end) })
    }
  }
  runs.sort((a, b) => a.from - b.from)
  const out: Run[] = []
  for (const run of runs) {
    const last = out[out.length - 1]
    if (last && run.from <= last.to + 0.001) last.to = Math.max(last.to, run.to)
    else out.push({ ...run })
  }
  return out
}

const Runs = ({ runs, name }: { runs: Run[]; name: string }) => (
  <>{runs.map((r, i) => <span key={i} className={name} style={{ left: pct(r.from), width: pct(r.to - r.from) }} />)}</>
)

/** A break in the line, where time was cut out. Its label says how much. */
export function Breaks({ axis, labels }: { axis: Axis; labels?: boolean }) {
  return (
    <>
      {axis.breaks.map((b) => (
        <span key={b.t0} className={`rp-break${b.x1 >= 0.999 ? " last" : b.x0 <= 0.001 ? " first" : ""}`} style={{ left: pct(b.x0), width: pct(b.x1 - b.x0) }}>
          {labels ? <span className="rp-break-label">{span(b.t1 - b.t0)}</span> : null}
        </span>
      ))}
    </>
  )
}

export const Track = memo(function Track({ line, axis, end }: { line: Timeline; axis: Axis; end: number }) {
  return (
    <span className="rp-track" aria-hidden="true">
      <span className="rp-rail" />
      <Runs runs={joined(line, axis, end, "work")} name="rp-lit" />
      <Runs runs={joined(line, axis, end, "now")} name="rp-lit now" />
      <Runs runs={joined(line, axis, end, "wait")} name="rp-held" />
      <Breaks axis={axis} labels />
      {line.markers.map((m) => <span key={`${m.kind}.${m.event}`} className={`rp-tick ${m.kind}`} style={{ left: pct(axis.toX(m.at)) }} />)}
    </span>
  )
})
