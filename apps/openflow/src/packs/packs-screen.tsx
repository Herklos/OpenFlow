// /packs: ready-made flows, boards and records for a field of work, to look through and add.
import { useState } from "react"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { Disclosure } from "../settings/kit/disclosure"
import { StateWord } from "../settings/kit/state-word"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { bringsText, findPacks, groupPacks, missing, orderPacks } from "./model.ts"
import { PackDetail } from "./pack-detail"
import type { PackRow, PacksPayload } from "../../../../src/flow/web/contract.ts"
import "../styles/settings.css"
import "../styles/packs.css"

function Row({ pack, onAdded }: { pack: PackRow; onAdded: () => void }) {
  const lacking = pack.installed ? missing(pack).length : 0
  return (
    <Disclosure
      summary={
        <>
          <span className="title">{pack.title}</span>
          {pack.installed ? <StateWord {...(lacking ? { mark: "waiting", word: "Added, something to set up" } : { mark: "succeeded", word: "Added" })} /> : null}
          <span className="note">{pack.description}</span>
          <span className="sub">{bringsText(pack)}</span>
        </>
      }
    >
      <PackDetail pack={pack} onAdded={onAdded} />
    </Disclosure>
  )
}

export function PacksScreen() {
  const flow = useFlow()
  const [round, setRound] = useState(0)
  const [search, setSearch] = useState("")
  const found = useResource<PacksPayload>(flow.client, "/packs", `${flowsKey(flow.live)}.${round}`)
  const packs = found.data?.packs
  const [order, setOrder] = useState<string[]>()
  // The order is that of the first look: a pack stays where it is when it is added.
  const [before, setBefore] = useState<string[]>([])
  if (packs && !order) {
    setOrder(orderPacks(packs).map((p) => p.name))
    setBefore(packs.filter((p) => p.installed).map((p) => p.name))
  }
  const place = (name: string) => ((order?.indexOf(name) ?? -1) + 1 || Number.MAX_SAFE_INTEGER)
  const shown = findPacks(packs ?? [], search).sort((a, b) => place(a.name) - place(b.name))
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-packs">
          <div className="of-section-head">
            <h1 id="h-packs">Packs</h1>
            {packs?.length ? <div className="search"><Input value={search} onChange={setSearch} label="Search packs" placeholder="Search packs" /></div> : null}
          </div>
          <p className="of-pack-intro">Ready-made flows, boards and records for a field of work. Adding one copies its files into your project, and you can change them there.</p>
          {found.error ? <LoadError error={found.error} /> : null}
          {!packs && !found.error ? <Loading lines={6} /> : null}
          {groupPacks(shown, (pack) => before.includes(pack.name)).map(([title, list]) => (
            <div key={title} className="of-pack-group">
              <h2>{title}</h2>
              <ul className="of-list">{list.map((pack) => <li key={pack.name}><Row pack={pack} onAdded={() => setRound(round + 1)} /></li>)}</ul>
            </div>
          ))}
          {packs && !shown.length ? <Empty title={`No pack matches "${search.trim()}"`} action={<Button onPress={() => setSearch("")}>Clear the search</Button>} /> : null}
        </section>
      </div>
    </div>
  )
}
