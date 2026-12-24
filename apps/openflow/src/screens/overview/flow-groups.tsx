// Many flows, folded under the domain they belong to. Only an open one loads its drawings.
import type { DomainSummary, FlowSummary } from "../../../../../src/flow/web/contract.ts"
import { DomainMark } from "../../domain-edit/mark"
import { plural } from "../../model/format.ts"
import { sortByTitle } from "../../model/groups.ts"
import { Disclosure } from "../../settings/kit/disclosure"
import { TextLink } from "../../ui/text"
import { domainHref } from "../../views/model/screens.ts"
import { FlowRows } from "./flow-rows"
import "../../styles/settings.css"

const about = (flows: FlowSummary[]): string => {
  const active = flows.reduce((sum, f) => sum + f.runs.active, 0)
  return `${plural(flows.length, "flow")}${active ? `, ${active} in progress` : ""}`
}

export function FlowGroups({ flows, domains }: { flows: FlowSummary[]; domains: DomainSummary[] }) {
  const alone = flows.filter((f) => !domains.some((d) => d.flows.includes(f.name)))
  return (
    <ul className="of-list of-flow-groups">
      {sortByTitle(domains).map((domain) => {
        const own = flows.filter((f) => domain.flows.includes(f.name))
        const title = domain.title ?? domain.name
        return (
          <li key={domain.name}>
            <Disclosure
              summary={<><DomainMark color={domain.color} /><span className="title">{title}</span><span className="sub">{about(own)}</span>{domain.description ? <span className="note">{domain.description}</span> : null}</>}
              aside={<TextLink href={domainHref(domain.name)}>Open {title}</TextLink>}
            >
              <FlowRows flows={own} />
            </Disclosure>
          </li>
        )
      })}
      {alone.length ? (
        <li><Disclosure start summary={<><span className="title">Not in a domain</span><span className="sub">{about(alone)}</span></>}><FlowRows flows={alone} /></Disclosure></li>
      ) : null}
    </ul>
  )
}
