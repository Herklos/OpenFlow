import type { FlowDef, RunState } from "../../../../src/flow/types.ts"
import { STRIP_H, stripShape } from "../model/strip.ts"

/** The stage's drawing at list size: stops only, coloured by state. */
export function Strip({ def, run, width = 200 }: { def: FlowDef; run?: Pick<RunState, "nodes" | "edges">; width?: number }) {
  const shape = stripShape(def.nodes, def.edges, width)
  const look = (id: string) => {
    if (!run) return "plain"
    const own = run.edges[id]
    return own?.status === "taken" || (own?.loops ?? 0) > 0 ? "lit" : own?.status === "not_taken" ? "off" : "idle"
  }
  return (
    <svg className="of-strip" width={shape.width} height={STRIP_H} viewBox={`0 0 ${shape.width} ${STRIP_H}`} aria-hidden="true">
      {[...shape.lines].sort((a, b) => Number(look(a.id) === "lit") - Number(look(b.id) === "lit")).map((line) => <path key={line.id} className={`rail ${look(line.id)}`} d={line.path} />)}
      {shape.dots.map((dot) => {
        const status = run?.nodes[dot.id]?.status ?? (run ? "pending" : "plain")
        const now = status === "running" || status === "retrying" || status === "waiting" || status === "interrupted"
        return <circle key={dot.id} className={`dot st-${status}`} cx={dot.x} cy={dot.y} r={now ? 6 : 3.5} />
      })}
    </svg>
  )
}
