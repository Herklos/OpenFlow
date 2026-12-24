import Svg, { G, Path, Rect, Text as SvgText } from "react-native-svg"
import { useTheme } from "../../../openboard/src/theme"
import type { EdgeStatus, FlowEdge } from "../../../../src/flow/types.ts"
import type { Layout } from "../model/layout.ts"
import { edgeText, edgeTitle } from "../model/node-text.ts"

type EdgeState = { status: EdgeStatus; loops: number }

export function Edges({ layout, edges, states }: { layout: Layout; edges: FlowEdge[]; states?: Record<string, EdgeState> }) {
  const { theme } = useTheme()
  const { colors } = theme
  const byId = new Map(edges.map((edge) => [edge.id, edge]))
  const looks = layout.routes.map((route) => {
    const edge = byId.get(route.id)!
    const state = states?.[route.id]
    const loops = state?.loops ?? 0
    const taken = state?.status === "taken" || loops > 0
    const off = state?.status === "not_taken" && !loops
    const color = taken ? colors.accent : edge.on === "failure" || edge.on === "exhausted" ? colors.warn : colors.ink3
    return { route, edge, taken, off, color, text: edgeText(edge, loops), loops }
  })
  // Taken edges paint last so they stay on top where curves overlap.
  looks.sort((a, b) => Number(a.taken) - Number(b.taken))
  return (
    <Svg width={layout.width} height={layout.height} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" } as object} aria-hidden={true}>
      {looks.map(({ route, edge, taken, off, color }) => (
        <G key={route.id} opacity={off ? 0.35 : 1}>
          <Path d={route.path} fill="none" stroke={color} strokeWidth={taken ? 2.5 : 1.5} strokeDasharray={route.loop || edge.on !== "success" || off ? "6 5" : undefined} />
          <Path d={route.arrow} fill={color} />
        </G>
      ))}
      {looks.map(({ route, edge, taken, off, text }) => {
        if (!text) return null
        const width = text.length * 6.2 + 14
        return (
          <G key={route.id} opacity={off ? 0.55 : 1} transform={route.upright ? `rotate(-90 ${route.label.x} ${route.label.y})` : undefined}>
            <title>{edgeTitle(edge)}</title>
            <Rect x={route.label.x - width / 2} y={route.label.y - 10} width={width} height={20} rx={10} fill={colors.bg} stroke={taken ? colors.accent : colors.border} />
            <SvgText x={route.label.x} y={route.label.y + 4} textAnchor="middle" fontSize={11} fontFamily={theme.fonts.sans} fill={taken ? colors.accent : colors.ink2}>{text}</SvgText>
          </G>
        )
      })}
    </Svg>
  )
}
