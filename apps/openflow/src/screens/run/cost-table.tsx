// What each step of a run cost, so that the dear one is seen at once.
import type { FlowEvent, RunState, Usage } from "../../../../../src/flow/types.ts"
import { duration, plural } from "../../model/format.ts"
import { nodeTitle } from "../../model/node-text.ts"
import { Meter } from "../../settings/kit/meter"
import { Text } from "../../ui/text"
import { costBySteps, isUnpriced, shortCount, spentText, tokensOf } from "../model/spent.ts"
import "../../styles/runs/agent-log.css"

/** `total` is with the runs this one started, which are not in its own journal. */
export function CostTable({ run, events, total, at }: { run: RunState; events: FlowEvent[]; total: Usage; at: number | null }) {
  const steps = costBySteps(events, at)
  if (!steps.length && !tokensOf(total)) return null
  const others = { tokens: tokensOf(total) - tokensOf(run.usage), cost: (total.cost_usd ?? 0) - (run.usage.cost_usd ?? 0) }
  const money = (cost: number, unpriced: boolean) => (cost || !unpriced ? spentText(cost) : "No price known")
  const unpriced = steps.some((s) => s.unpriced)
  const cap = run.def.budget?.cost_usd
  const spent = total.cost_usd ?? 0
  return (
    <section>
      <h3>Cost</h3>
      <table className="of-cost">
        <thead><tr><th scope="col">Step</th><th scope="col" className="num">Tokens</th><th scope="col" className="num">Cost</th></tr></thead>
        <tbody>
          {steps.map((s) => {
            const node = run.def.nodes.find((n) => n.id === s.node)
            return (
              <tr key={s.node}>
                <th scope="row">{node ? nodeTitle(node) : s.node}<span className="sub">{[plural(s.calls, "attempt"), s.failed ? `${s.failed} failed` : "", s.ms ? duration(s.ms) : ""].filter(Boolean).join(", ")}</span></th>
                <td className="num" title={`${s.tokens.toLocaleString("en-US")} tokens`}>{shortCount(s.tokens)}</td>
                <td className="num">{money(s.cost, s.unpriced > 0)}</td>
              </tr>
            )
          })}
          {others.tokens > 0 ? <tr><th scope="row">Runs it started</th><td className="num">{shortCount(others.tokens)}</td><td className="num">{money(Math.max(0, others.cost), !others.cost)}</td></tr> : null}
        </tbody>
        <tfoot><tr><th scope="row">All</th><td className="num">{shortCount(tokensOf(total))}</td><td className="num">{money(spent, isUnpriced(total))}</td></tr></tfoot>
      </table>
      {cap ? <><Meter share={Math.min(1, spent / cap)} full={spent >= cap} /><Text size={12} tone="ink2">This run pauses once it has spent ${cap.toFixed(2)}.</Text></> : null}
      <Text size={12} tone="ink2">Tokens are those read and written. An attempt counts once it has ended.{unpriced ? " A model without a known price, such as one of a subscription, is not counted in the cost." : ""}</Text>
    </section>
  )
}
