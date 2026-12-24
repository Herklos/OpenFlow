import type { NodeType } from "../../../../src/flow/types.ts"

export function TypeIcon({ type, size = 16 }: { type: NodeType; size?: number }) {
  return (
    <svg className="of-type-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {type === "agent" ? <path d="M12 3l2.200 5.800L20 11l-5.800 2.200L12 19l-2.200-5.800L4 11l5.800-2.200z" /> : null}
      {type === "script" ? <path d="M4 6l6 6-6 6M13 18h7" /> : null}
      {type === "human" ? <><circle cx={12} cy={8} r={4} /><path d="M4.500 21a7.5 7.5 0 0 1 15 0" /></> : null}
      {type === "flow" ? <><rect x={3} y={3} width={7} height={7} rx={1.5} /><rect x={14} y={14} width={7} height={7} rx={1.5} /><path d="M10 6.500h4a3 3 0 0 1 3 3V14" /></> : null}
      {type === "set" ? <path d="M5 9h14M5 15h14" /> : null}
      {type === "wait" ? <><circle cx={12} cy={12} r={9} /><path d="M12 7v5l3 2" /></> : null}
    </svg>
  )
}
