import Svg, { Circle, Path, Rect } from "react-native-svg"
import type { NodeType } from "../../../../src/flow/types.ts"

export function TypeIcon({ type, color, size = 16 }: { type: NodeType; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
      {type === "agent" ? <Path d="M12 3l2 5.5L19.5 11 14 13l-2 6-2-6-5.5-2L10 8.500z" /> : null}
      {type === "script" ? <Path d="M4 6l6 6-6 6M13 18h7" /> : null}
      {type === "human" ? <><Circle cx={12} cy={8} r={4} /><Path d="M4.500 21a7.5 7.5 0 0 1 15 0" /></> : null}
      {type === "flow" ? <><Rect x={3} y={3} width={7} height={7} rx={1.5} /><Rect x={14} y={14} width={7} height={7} rx={1.5} /><Path d="M10 6.500h4a3 3 0 0 1 3 3V14" /></> : null}
      {type === "set" ? <Path d="M5 9h14M5 15h14" /> : null}
      {type === "wait" ? <><Circle cx={12} cy={12} r={9} /><Path d="M12 7v5l3 2" /></> : null}
    </Svg>
  )
}
