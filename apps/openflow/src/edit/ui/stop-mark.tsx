// A small stop on a line, one drawing for each kind of step.
import type { NodeType } from "../../../../../src/flow/types.ts"

const GLYPHS: Record<NodeType, string> = {
  agent: "M10 5.5l1.2 3.3 3.3 1.2-3.3 1.2L10 14.5l-1.2-3.3L5.5 10l3.3-1.2z",
  script: "M6.5 7l3 3-3 3M11 13h3",
  human: "M10 9.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM5.8 14.6c.5-2.3 2.1-3.4 4.2-3.4s3.7 1.1 4.2 3.4",
  flow: "M6.5 6.5h3v7h4M13.5 6.5h-4",
  set: "M6 8h8M6 12h8",
  wait: "M10 6v4l2.6 1.6",
  http: "M6 10h8M11 7l3 3-3 3",
  tool: "M7 13l6-6M6 8l2-2M12 14l2-2",
  record: "M6.5 6h7v8h-7zM8.5 9h3M8.5 11.5h3",
}

export function StopMark({ type }: { type: NodeType }) {
  return (
    <svg className="of-ed-mark" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.5" y="1.5" width="17" height="17" rx="5" />
      <path d={GLYPHS[type]} />
    </svg>
  )
}
