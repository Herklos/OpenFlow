import { useState } from "react"
import type { ProvidersPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { Banner, Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { StoppedProviders } from "./kit/stopped-providers"
import { CopyLine } from "./kit/copy-line"
import { ProviderRow } from "./provider-row"
import { LONG_LIST, shownProviders } from "./providers.ts"

export function ProvidersSection() {
  const flow = useFlow()
  // Asking opencode is slow: not on every step of a run.
  const found = useResource<ProvidersPayload>(flow.client, "/providers", `${flow.live.all}.${flow.live.flows}`)
  const [all, setAll] = useState(false)
  const [search, setSearch] = useState("")
  const data = found.data
  if (!data) return found.error ? <LoadError error={found.error} /> : <Loading />
  const long = data.offered.length > LONG_LIST
  const shown = shownProviders(data.offered, all, search)
  return (
    <>
      <div className="of-settings-intro"><p>The services that run your agents, and whether this machine is signed in to them.</p></div>
      {found.error ? <LoadError error={found.error} /> : null}
      <StoppedProviders />
      {data.catalog ? null : <Banner tone="failed">opencode could not say which providers it has. Check that it is installed on this machine, with openflow doctor.</Banner>}
      {long && all ? <div className="of-settings-search"><Input label="Search providers" placeholder="Search providers" value={search} onChange={setSearch} /></div> : null}
      {shown.length ? (
        <ul className="of-list">{shown.map((provider) => <li key={provider.id}><ProviderRow provider={provider} /></li>)}</ul>
      ) : data.offered.length ? (
        <p className="of-settings-note" role="status">{all ? "No provider matches. Try other words." : "No provider is signed in or used by a flow yet. Show all providers to pick one."}</p>
      ) : data.catalog ? (
        <>
          <Empty title="No providers yet" body="Sign in to a provider in a terminal, then come back to this page." />
          <CopyLine text="opencode auth login" label="the sign-in command" />
        </>
      ) : null}
      {long ? <div><Button onPress={() => { setAll(!all); setSearch("") }}>{all ? "Show fewer providers" : `Show all ${data.offered.length} providers`}</Button></div> : null}
    </>
  )
}
