// /domain?name=&screen=: a domain's screens as tabs. Without a name, the list of domains.
import { Link, useLocalSearchParams, useRouter } from "expo-router"
import type { DomainPayload, DomainsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { Empty, Loading, LoadError, Problems } from "../ui/banner"
import { Segmented } from "../ui/segmented"
import { TextLink } from "../ui/text"
import { countsText, domainHref, pickScreen } from "./model/screens.ts"
import { ScreenView } from "./screen-view"

function DomainList() {
  const flow = useFlow()
  const found = useResource<DomainsPayload>(flow.client, "/domains", flowsKey(flow.live))
  const domains = found.data?.domains
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-domains">
          <div className="of-section-head"><h1 id="h-domains">Domains</h1></div>
          {found.error ? <LoadError error={found.error} /> : null}
          {!domains && !found.error ? <Loading /> : null}
          {domains && !domains.length ? <Empty title="No domains yet" body="A domain groups flows and says how to follow their work. Add a YAML file under .flows/domains/." /> : null}
          {domains?.length ? (
            <ul className="of-list">
              {domains.map((domain) => (
                <li key={domain.name}>
                  <Link href={domainHref(domain.name)} className="of-domain">
                    <span className="title">{domain.title ?? domain.name}</span>
                    <span>{domain.valid ? domain.description : "This domain file has errors."}</span>
                    <span>{countsText(domain.runs)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  )
}

function DomainView({ name }: { name: string }) {
  const flow = useFlow()
  const router = useRouter()
  const { screen } = useLocalSearchParams<{ screen?: string }>()
  const found = useResource<DomainPayload>(flow.client, `/domains/${encodeURIComponent(name)}`, flowsKey(flow.live))
  const domain = found.data?.domain
  if (!domain) return <div className="of-page"><div className="of-column">{found.error ? <><LoadError error={found.error} /><TextLink href="/">See all flows</TextLink></> : <Loading />}</div></div>
  const current = pickScreen(domain.screens, screen)
  return (
    <div className="of-screen">
      <div className="of-bar">
        <div className="name">
          <h1>{domain.title ?? domain.name}</h1>
          <div className="meta">
            {domain.description ? <span>{domain.description}</span> : null}
            <span>{countsText(domain.runs)}</span>
          </div>
        </div>
        {current ? (
          <div className="tools">
            <Segmented label="Screen" value={current.id} onChange={(id) => router.setParams({ screen: id })} options={domain.screens.map((s) => ({ value: s.id, label: s.title }))} />
          </div>
        ) : null}
      </div>
      {domain.problems.length ? <div className="of-problem-strip"><Problems problems={domain.problems} /></div> : null}
      {current ? <ScreenView key={current.id} owner="domain" name={name} id={current.id} /> : <div className="of-page"><div className="of-column"><Empty title="No screens to show" body="Fix the errors in the domain file." /></div></div>}
    </div>
  )
}

export function DomainScreen() {
  const { name = "" } = useLocalSearchParams<{ name?: string }>()
  return name ? <DomainView key={name} name={name} /> : <DomainList />
}
