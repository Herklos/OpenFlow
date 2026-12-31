// The runs that triggers started after this one, and what all of it has used.
import type { RunPayload } from "../../../../../src/flow/web/contract.ts"
import { plural } from "../../model/format.ts"
import { statusLook } from "../../model/status.ts"
import { Text, TextLink } from "../../ui/text"
import { isUnpriced, shortCount, spentText, tokensOf } from "../model/spent.ts"
import "../../styles/runs/agent-log.css"

type Usage = NonNullable<RunPayload["chain"]>["usage"]
const money = (u: Usage) => (isUnpriced(u) ? "No price known" : spentText(u.cost_usd ?? 0))

export function ChainList({ chain }: { chain: NonNullable<RunPayload["chain"]> }) {
  const used = tokensOf(chain.usage) > 0 || !!chain.usage.cost_usd
  const more = (chain.count ?? 0) - chain.next.length
  return (
    <section>
      <h3>Runs it set off</h3>
      <table className="of-cost">
        <thead><tr><th scope="col">Run</th>{used ? <><th scope="col" className="num">Tokens</th><th scope="col" className="num">Cost</th></> : null}</tr></thead>
        <tbody>
          {chain.next.map((one) => (
            <tr key={one.id}>
              <th scope="row">
                <TextLink href={`/run?id=${encodeURIComponent(one.id)}`}>{one.title ?? one.flow_title ?? one.flow}</TextLink>
                {/* Runs about one record all have its title: the flow tells them apart. */}
                <span className="sub">{[...(one.title ? [one.flow_title ?? one.flow] : []), statusLook(one.status).label, one.runs ? `set off ${plural(one.runs, "more run")}` : ""].filter(Boolean).join(", ")}</span>
              </th>
              {used ? <><td className="num">{shortCount(tokensOf(one.usage))}</td><td className="num">{money(one.usage)}</td></> : null}
            </tr>
          ))}
        </tbody>
        {used ? <tfoot><tr><th scope="row">With this run</th><td className="num">{shortCount(tokensOf(chain.usage))}</td><td className="num">{money(chain.usage)}</td></tr></tfoot> : null}
      </table>
      {more > 0 ? <Text size={12} tone="ink2">The newest {chain.next.length} of {chain.count} are shown.</Text> : null}
      {used ? <Text size={12} tone="ink2">The cost of a run is with the runs it called and those it set off.</Text> : null}
    </section>
  )
}
