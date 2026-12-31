import { useState } from "react"
import { Link, useRouter } from "expo-router"
import type { DomainsPayload, FlowsPayload, RunsPayload, RunSummary } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useRunStates } from "../../api/use-graphs.ts"
import { useNow } from "../../api/use-now.ts"
import { useResource } from "../../api/use-resource.ts"
import { DomainMark } from "../../domain-edit/mark"
import { Strip } from "../../graph/strip"
import { elapsed } from "../../model/format.ts"
import { isMoving, sortByTitle } from "../../model/groups.ts"
import { asDrawn } from "../../model/status.ts"
import { flowsKey, runsKey } from "../../model/stream.ts"
import { useShell } from "../../shell/context.ts"
import { Empty, Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Input } from "../../ui/field"
import { Section } from "../../blocks/section"
import { Status } from "../../ui/status"
import { domainHref } from "../../views/model/screens.ts"
import { FailingPolls } from "../../settings/kit/failing-polls"
import { AfterStop, LastStop, leftByStop } from "../../settings/kit/after-stop"
import { RefusedStarts } from "../../settings/kit/refused-starts"
import { StoppedProviders } from "../../settings/kit/stopped-providers"
import { FlowGroups } from "./flow-groups"
import { FlowRows } from "./flow-rows"
import { InYourName } from "./in-your-name"
import { runPlace } from "../run-table"
import { WaitingList } from "../waiting-list"

function Running({ runs, titles }: { runs: RunSummary[]; titles: Record<string, string | undefined> }) {
  const states = useRunStates(runs)
  const now = useNow(true)
  return (
    <ul className="of-list">
      {runs.map((run) => {
        const state = states[run.id] && asDrawn(states[run.id]!)
        const place = runPlace(run, state)
        const title = run.title ?? titles[run.flow] ?? state?.def.title ?? run.flow
        return (
          <li key={run.id}>
            <Link href={`/run?id=${encodeURIComponent(run.id)}`} className="of-moving">
              <span className="drawing">{state ? <Strip def={state.def} run={state} width={220} /> : null}</span>
              <span className="name">
                <span className="title">{title}</span>
                {title === run.flow ? null : <span className="sub">{run.flow}</span>}
                {place ? <span className="sub">At {place}</span> : null}
              </span>
              <Status status={run.status} />
              <span className="time">{run.started_at ? elapsed(run.first_started_at ?? run.started_at, run.ended_at, now) : ""}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** From here on, flows are folded under their domains. */
const MANY = 8

export function OverviewScreen() {
  const flow = useFlow()
  const shell = useShell()
  const router = useRouter()
  const found = useResource<FlowsPayload>(flow.client, "/flows", flowsKey(flow.live))
  const recent = useResource<RunsPayload>(flow.client, "/runs?limit=100", runsKey(flow.live))
  const grouped = useResource<DomainsPayload>(flow.client, "/domains", flowsKey(flow.live))
  const [search, setSearch] = useState("")
  const domains = grouped.data?.domains ?? []
  // Without the domains yet, a long list would show flat for a moment.
  const flows = grouped.data || grouped.error ? found.data?.flows : undefined
  const many = domains.length > 0 && (flows?.length ?? 0) > MANY
  const moving = recent.data?.runs.filter((r) => isMoving(r.status)) ?? []
  const word = search.trim().toLowerCase()
  const shown = sortByTitle(flows?.filter((f) => `${f.name} ${f.title ?? ""} ${f.description ?? ""}`.toLowerCase().includes(word)) ?? [])
  const titles = Object.fromEntries((flows ?? []).map((f) => [f.name, f.title]))
  const create = <Button disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={shell.create}>Create a flow</Button>
  return (
    <div className="of-page">
      <div className="of-column">
        <h1 className="of-hidden">Overview</h1>
        <LastStop />
        {found.error ? <LoadError error={found.error} /> : null}
        {!flows && found.loading ? <Loading lines={6} /> : null}
        {flow.needs.length || flow.suspended.length || flow.polls.length || flow.refused.length || leftByStop(flow.stop) ? (
          <Section title="Waiting for you" count={flow.asked + flow.suspended.length + flow.refused.length + leftByStop(flow.stop)}>
            <StoppedProviders />
            <FailingPolls />
            <RefusedStarts />
            <AfterStop />
            {flow.needs.length ? <WaitingList needs={flow.needs} limit={5} more="/needs" /> : null}
          </Section>
        ) : null}
        <InYourName />
        {moving.length ? (
          <Section title="In progress">
            <Running runs={moving} titles={titles} />
          </Section>
        ) : null}
        {domains.length && !many ? (
          <Section title="Domains" href="/domain">
            <div className="of-domain-links">
              {sortByTitle(domains).map((domain) => (
                <Link key={domain.name} href={domainHref(domain.name)}>
                  <DomainMark color={domain.color} />
                  <span>{domain.title ?? domain.name}</span>
                </Link>
              ))}
            </div>
          </Section>
        ) : null}
        {flows && !flows.length ? <Empty title="No flows yet" body="A flow is a line of steps run by agents, scripts and people. Start from a pack for your field of work, or create one." action={<div className="of-actions"><Button kind="primary" onPress={() => router.push("/packs")}>Browse packs</Button>{create}</div>} /> : null}
        {flows?.length ? (
          <Section title="Flows" actions={<><div className="search"><Input value={search} onChange={setSearch} label="Search flows" placeholder="Search flows" /></div>{create}</>}>
            {many && !word ? <FlowGroups flows={shown} domains={domains} /> : shown.length ? <FlowRows flows={shown} /> : <Empty title={`No flow matches "${search.trim()}"`} action={<Button onPress={() => setSearch("")}>Clear the search</Button>} />}
          </Section>
        ) : null}
      </div>
    </div>
  )
}
