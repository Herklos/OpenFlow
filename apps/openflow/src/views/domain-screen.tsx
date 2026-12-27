// /domain?name=&screen=&edit=: a domain's screens as tabs, or its editor. Without a name, the list of domains.
import { Link, useLocalSearchParams, useRouter } from "expo-router"
import type { DomainPayload, DomainsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { DomainEditScreen } from "../domain-edit/domain-editor"
import { DomainMark } from "../domain-edit/mark"
import { plural } from "../model/format.ts"
import { sortByTitle } from "../model/groups.ts"
import { flowsKey } from "../model/stream.ts"
import { useShell } from "../shell/context.ts"
import { Empty, Loading, LoadError, Problems } from "../ui/banner"
import { useNow } from "../api/use-now.ts"
import { browserZone, clockIn, sameClock } from "../data/zones.ts"
import { Button } from "../ui/button"
import { Menu } from "../ui/menu"
import { Segmented } from "../ui/segmented"
import { Status } from "../ui/status"
import { TextLink } from "../ui/text"
import { countsText, domainHref, pickScreen } from "./model/screens.ts"
import { ScreenView } from "./screen-view"

function DomainList() {
  const flow = useFlow()
  const router = useRouter()
  const shell = useShell()
  const found = useResource<DomainsPayload>(flow.client, "/domains", flowsKey(flow.live))
  const domains = found.data && sortByTitle(found.data.domains)
  const packs = <Button onPress={() => router.push("/packs")}>Browse packs</Button>
  const create = <Button disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={shell.createDomain}>Create a domain</Button>
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-domains">
          <div className="of-section-head"><h1 id="h-domains">Domains</h1>{domains?.length ? <div className="of-actions">{packs}{create}</div> : null}</div>
          {found.error ? <LoadError error={found.error} /> : null}
          {!domains && !found.error ? <Loading /> : null}
          {domains && !domains.length ? <Empty title="No domains yet" body="A domain groups flows and says how to follow their work. A pack brings one that is ready." action={<div className="of-actions">{packs}{create}</div>} /> : null}
          {domains?.length ? (
            <ul className="of-list">
              {domains.map((domain) => (
                <li key={domain.name}>
                  <Link href={domainHref(domain.name)} className="of-domain-row">
                    <DomainMark color={domain.color} />
                    <span className="text">
                      <span className="title">{domain.title ?? domain.name}</span>
                      <span className="sub">{domain.valid ? domain.description : "This domain file has errors."}</span>
                      <span className="sub">{plural(domain.flows.length, "flow")}</span>
                    </span>
                    <span className="marks">
                      {domain.runs.waiting ? <Status status="waiting" label={`${domain.runs.waiting} waiting`} /> : null}
                      {domain.runs.active ? <Status status="running" label={`${domain.runs.active} in progress`} /> : null}
                    </span>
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

/** One flow starts at once; of several, the person picks. */
function Start({ flows }: { flows: DomainPayload["flows"] }) {
  const { blocked } = useFlow()
  const shell = useShell()
  const startable = flows.filter((f) => f.valid)
  const why = blocked || (startable.length ? "" : "Fix the errors in the flows first.")
  if (why || flows.length === 1) return <Button kind="primary" disabled={Boolean(why)} title={why || undefined} onPress={() => shell.run(startable[0]!.name)}>Start</Button>
  const twice = new Set(flows.map((f) => f.title).filter((t, i, all) => all.indexOf(t) !== i))
  return (
    <Menu kind="primary" label="Start a flow" items={flows.map((f) => ({ label: f.title && !twice.has(f.title) ? f.title : f.name, disabled: !f.valid, hint: f.valid ? undefined : "This flow has errors.", onSelect: () => shell.run(f.name) }))}>Start</Menu>
  )
}

/** Said only when the domain goes by another clock than the reader. */
function Clock({ zone }: { zone: string }) {
  const now = new Date(useNow())
  return sameClock(zone, browserZone(), now) ? null : <span>{zone}, {clockIn(zone, now)}</span>
}

function DomainView({ name }: { name: string }) {
  const flow = useFlow()
  const router = useRouter()
  const { screen, edit } = useLocalSearchParams<{ screen?: string; edit?: string }>()
  const found = useResource<DomainPayload>(flow.client, `/domains/${encodeURIComponent(name)}`, flowsKey(flow.live))
  const domain = found.data?.domain
  if (!found.data || !domain) return <div className="of-page"><div className="of-column">{found.error ? <><LoadError error={found.error} /><TextLink href="/domain">See all domains</TextLink></> : <Loading />}</div></div>
  if (edit) return <DomainEditScreen name={name} payload={found.data} onExit={() => router.setParams({ edit: undefined })} />
  const current = pickScreen(domain.screens, screen)
  return (
    <div className="of-screen">
      <div className="of-bar domain">
        <div className="name">
          <h1 className="of-domain-name"><DomainMark color={domain.color} /><span>{domain.title ?? domain.name}</span></h1>
          <div className="meta">
            {domain.description ? <span className="about">{domain.description}</span> : null}
            <span>{countsText(domain.runs)}</span>
            <Clock zone={found.data.timezone} />
          </div>
        </div>
        <div className="tools">
          {found.data.flows.length ? <Start flows={found.data.flows} /> : null}
          <Button onPress={() => router.setParams({ edit: "1" })}>Edit</Button>
        </div>
        {current ? <div className="tabs"><Segmented label="Screen" value={current.id} onChange={(id) => router.setParams({ screen: id, filter: undefined, only: undefined })} more="All screens" options={domain.screens.map((s) => ({ value: s.id, label: s.title }))} /></div> : null}
      </div>
      {domain.problems.length ? <div className="of-problem-strip"><Problems problems={domain.problems} /></div> : null}
      {current ? <ScreenView key={current.id} owner="domain" name={name} id={current.id} /> : <div className="of-page"><div className="of-column"><Empty title="No screens to show" body="Fix the errors in the domain file." action={<Button onPress={() => router.setParams({ edit: "1" })}>Edit the domain</Button>} /></div></div>}
    </div>
  )
}

export function DomainScreen() {
  const { name = "" } = useLocalSearchParams<{ name?: string }>()
  return name ? <DomainView key={name} name={name} /> : <DomainList />
}
