// The tools the agent of a step used. The arguments are not in the journal: a write shows them before it is sent.
import type { FlowEvent, FlowNode, NodeState } from "../../../../src/flow/types.ts"
import { dateText } from "../data/format.ts"
import { Fold } from "../data/fold"
import { partName } from "../model/node-text.ts"
import { StateWord } from "../settings/kit/state-word"
import { callsOf } from "./model/calls.ts"

export function ToolCalls({ events, node, state, at }: { events: FlowEvent[]; node: FlowNode; state: NodeState; at: number | null }) {
  const calls = callsOf(events, node.id, state.visit, at)
  if (!calls.length) return null
  return (
    <section>
      <h3>Tools it used</h3>
      <Fold height={240}>
        <ol className="of-attempts">
          {calls.map((call) => (
            <li key={call.seq}>
              <span><b>{call.tool}</b> of {call.connection}</span>
              <StateWord mark={call.ok ? "succeeded" : "failed"} word={call.ok ? "Answered" : "Failed"} />
              <span className="time">{[dateText(call.at, "datetime") ?? "", call.index === undefined ? "" : partName(call.index, state)].filter(Boolean).join(", ")}</span>
            </li>
          ))}
        </ol>
      </Fold>
    </section>
  )
}
