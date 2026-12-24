// The drawing of a kind of step in a small frame: the same lines as on the graph.
import type { NodeType } from "../../../../../src/flow/types.ts"
import { TypeIcon } from "../../graph/type-icon"

export function StopMark({ type }: { type: NodeType }) {
  return <span className="of-ed-mark" aria-hidden="true"><TypeIcon type={type} size={14} /></span>
}
