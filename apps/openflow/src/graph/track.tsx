import { useEffect, useRef, useState } from "react"
import type { EdgeStatus, Problem } from "../../../../src/flow/types.ts"
import type { Layout, Route } from "../model/layout.ts"

export type TrackState = Record<string, { status: EdgeStatus; loops: number }>

const lookOf = (state: TrackState | undefined, id: string): "plain" | "lit" | "idle" | "off" => {
  if (!state) return "plain"
  const own = state[id]
  if (own?.status === "taken" || (own?.loops ?? 0) > 0) return "lit"
  return own?.status === "not_taken" ? "off" : "idle"
}

/** Edges that became lit while on screen, for the one moment of motion. */
function useFresh(state: TrackState | undefined): Set<string> {
  const before = useRef<Set<string> | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const lit = state ? Object.keys(state).filter((id) => lookOf(state, id) === "lit") : []
  const key = lit.join(" ")
  useEffect(() => {
    if (!state) { before.current = null; return }
    const had = before.current
    before.current = new Set(lit)
    if (had) setFresh(new Set(lit.filter((id) => !had.has(id))))
  }, [key, Boolean(state)])
  return fresh
}

export function Track({ layout, state, selected, hovered, problems, wire, onSelect, onHover }: {
  layout: Layout
  state?: TrackState
  selected?: string
  hovered?: string
  problems?: Record<string, Problem[]>
  /** A connection being dragged, as a path from its stop to the pointer. */
  wire?: { from: { x: number; y: number }; to: { x: number; y: number } }
  onSelect: (id: string) => void
  onHover: (id: string) => void
}) {
  const fresh = useFresh(state)
  const order = { off: 0, idle: 1, plain: 1, lit: 2 }
  const rank = (route: Route) => (route.id === selected || route.id === hovered ? 3 : order[lookOf(state, route.id)])
  const routes = [...layout.routes].sort((a, b) => rank(a) - rank(b))
  return (
    <svg className="of-track" width={layout.width} height={layout.height} aria-hidden="true">
      {routes.map((route) => {
        const look = lookOf(state, route.id)
        const own = `${look}${route.id === selected ? " selected" : ""}${route.id === hovered ? " hover" : ""}${problems?.[route.id]?.length ? " problem" : ""}`
        const filling = fresh.has(route.id)
        return (
          <g key={route.id} className={`of-rail ${own}`}>
            {filling ? <path className="bed" d={route.path} /> : null}
            <path key={filling ? "fill" : "line"} className={filling ? "line filling" : "line"} d={route.path} pathLength={filling ? 1 : undefined} />
            <path className="tip" d={route.arrow} />
            <path className="hit" d={route.path} data-edge={route.id} onClick={() => onSelect(route.id)} onPointerEnter={() => onHover(route.id)} onPointerLeave={() => onHover("")} />
          </g>
        )
      })}
      {wire ? <path className="of-wire" d={`M ${wire.from.x} ${wire.from.y} L ${wire.to.x} ${wire.to.y}`} /> : null}
    </svg>
  )
}
