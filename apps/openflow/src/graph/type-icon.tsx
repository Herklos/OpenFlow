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
      {type === "http" ? <><circle cx={12} cy={12} r={9} /><path d="M3 12h18M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.500-2.600-3.500-5.600-3.500-9s1-6.400 3.500-9z" /></> : null}
      {type === "tool" ? <path d="M14.500 5.500a4.500 4.500 0 0 0-5.700 5.700L3.500 16.500a2.1 2.1 0 0 0 3 3l5.300-5.300a4.500 4.500 0 0 0 5.7-5.700L14.500 11.500 12 11l-.5-2.500z" /> : null}
      {type === "chat" ? <path d="M4 5h16v11H11l-5 4v-4H4z" /> : null}
      {type === "file" ? <path d="M6 3h8l5 5v13H6zM14 3v5h5" /> : null}
      {type === "search" ? <><circle cx={10.5} cy={10.5} r={6.5} /><path d="M15.5 15.5L21 21" /></> : null}
      {type === "record" ? <><rect x={4} y={3} width={16} height={18} rx={2} /><path d="M8 8h8M8 12h8M8 16h4" /></> : null}
    </svg>
  )
}
