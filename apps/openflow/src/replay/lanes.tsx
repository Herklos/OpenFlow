// One lane per stop that ran: its attempts and waits, the decisions and failures, and the sidings where work went back.
import { memo } from "react"
import type { NodeState, RunState } from "../../../../src/flow/types.ts"
import { partName } from "../model/node-text.ts"
import { StatusMark } from "../ui"
import { ticks, type Axis } from "./model/axis.ts"
import type { Bar, Lane, Timeline } from "./model/timeline.ts"
import { span } from "./model/words.ts"
import { pct } from "./pointer.ts"
import { Breaks } from "./track.tsx"

const ROW = 14
const PAD = 8
export const laneHeight = (lane: Lane) => PAD * 2 + lane.rows * ROW + (lane.rows - 1) * 2

const describe = (lane: Lane, bar: Bar, end: number, state?: NodeState) =>
  `${lane.title}${bar.index === undefined ? "" : `, ${partName(bar.index, state)}`}, ${bar.kind === "wait" ? "waited" : `attempt ${bar.attempt} ${bar.status}`}, ${span((bar.open ? end : bar.end) - bar.start)}`

/** The names, each with the state it had at the moment shown. */
export function LaneNames({ line, shown }: { line: Timeline; shown: RunState }) {
  return (
    <ul className="rp-names" aria-label="Stops, with their state at the moment shown">
      {line.lanes.map((lane) => {
        const node = shown.nodes[lane.node]
        return (
          <li key={lane.node} style={{ height: laneHeight(lane) }} title={lane.title}>
            <StatusMark status={node?.status ?? "pending"} />
            <span className="rp-name">{lane.title}</span>
            <span className="rp-only">, {node?.status ?? "pending"}{(node?.visit ?? 0) > 1 ? `, visit ${node!.visit}` : ""}</span>
            {(node?.visit ?? 0) > 1 ? <span className="rp-visit" aria-hidden="true">×{node!.visit}</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

function Siding({ from, to, x }: { from: number; to: number; x: number }) {
  const up = to < from
  const bend = 16
  return (
    <svg x={pct(x)} overflow="visible" className="rp-siding">
      <path d={`M0 ${from} C ${-bend} ${from}, ${-bend} ${from}, ${-bend} ${from + (up ? -bend : bend)} L ${-bend} ${to + (up ? bend : -bend)} C ${-bend} ${to}, ${-bend} ${to}, -1 ${to}`} />
      <path className="head" d={`M0 ${to} l -6 -4 v 8 z`} />
    </svg>
  )
}

export const LanePlot = memo(function LanePlot({ line, axis, end, nodes }: { line: Timeline; axis: Axis; end: number; nodes: RunState["nodes"] }) {
  const tops = new Map<string, number>()
  let height = 0
  for (const lane of line.lanes) {
    tops.set(lane.node, height)
    height += laneHeight(lane)
  }
  const middle = (node: string) => tops.get(node)! + PAD + ROW / 2
  return (
    <div className="rp-plot-body" style={{ height }} aria-hidden="true">
      <Breaks axis={axis} />
      {line.lanes.map((lane) => (
        <div key={lane.node} className="rp-lane" style={{ top: tops.get(lane.node), height: laneHeight(lane) }}>
          <span className="rp-lane-rail" style={{ top: PAD + ROW / 2 }} />
          {lane.bars.map((bar, i) => {
            const x = axis.toX(bar.start)
            return <span key={i} className={`rp-bar ${bar.kind} ${bar.status}`} title={describe(lane, bar, end, nodes[lane.node])} style={{ left: pct(x), width: pct(axis.toX(bar.open ? end : bar.end) - x), top: PAD + bar.row * (ROW + 2), height: ROW }} />
          })}
        </div>
      ))}
      <svg className="rp-over" width="100%" height={height}>
        {line.markers.map((m) => {
          if (!tops.has(m.node)) return null
          const x = axis.toX(m.at)
          if (m.kind === "loop") return tops.has(m.to!) ? <Siding key={`l${m.event}`} x={x} from={middle(m.node)} to={middle(m.to!)} /> : null
          return (
            <svg key={`${m.kind}${m.event}`} x={pct(x)} y={middle(m.node)} overflow="visible" className={`rp-marker ${m.kind}`}>
              {m.kind === "failure" ? <path d="M-4 -4 L4 4 M4 -4 L-4 4" /> : <path d="M0 -6 L6 0 L0 6 L-6 0 Z" />}
            </svg>
          )
        })}
      </svg>
    </div>
  )
})

export function Ruler({ axis, width }: { axis: Axis; width: number }) {
  return (
    <div className="rp-ruler" aria-hidden="true">
      {ticks(axis, Math.min(0.5, 72 / Math.max(width, 1))).map((t) => <span key={t.x} style={{ left: pct(t.x) }}>{span(t.elapsed)}</span>)}
    </div>
  )
}
