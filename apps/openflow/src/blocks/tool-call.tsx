// What an agent wants to send to a service, before it is sent: which service, which tool, and exactly what.
import type { Json } from "../../../../src/flow/types.ts"
import { isObj } from "../data/shape.ts"
import { Value } from "../data/value"
import "../styles/compare.css"

export type ToolCallInfo = { connection: string; tool: string; arguments?: Json; writes?: boolean; description?: string; /** Which step asks. */ by?: string }

export function ToolCall({ call }: { call: ToolCallInfo }) {
  const args = call.arguments
  const none = args === undefined || args === null || (isObj(args) && !Object.keys(args).length)
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      <p>{call.by ?? "The agent"} asks to use <b>{call.tool}</b> of <b>{call.connection}</b>.{call.writes ? " It can change something there." : ""}</p>
      {call.description ? <p className="of-note">The service describes it as: {call.description}</p> : null}
      <div className="of-sent">
        <h4>What it sends</h4>
        {none ? <p>Nothing.</p> : <Value value={args} label={`Arguments of ${call.tool}`} />}
      </div>
    </div>
  )
}
