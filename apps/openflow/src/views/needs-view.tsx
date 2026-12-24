import { Link } from "expo-router"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useNow } from "../api/use-now.ts"
import { ago } from "../model/format.ts"
import { WaitingList } from "../screens/waiting-list"
import { Empty, Loading } from "../ui/banner"
import { Status } from "../ui/status"
import { needKey, runHref, splitNeeds } from "./model/screens.ts"

export function NeedsView({ screen }: { screen: Extract<ScreenPayload, { type: "needs" }> }) {
  const flow = useFlow()
  const now = useNow()
  const { asked, paused } = splitNeeds(screen.needs, flow.needs)
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        {!screen.needs.length ? <Empty title="Nothing is waiting for you" body="When a flow here asks a person to decide, the question appears." /> : null}
        {screen.needs.length && !asked.length && !paused.length ? <Loading /> : null}
        {asked.length ? <WaitingList needs={asked} /> : null}
        {paused.length ? (
          <ul className="of-list" aria-label="Paused runs">
            {paused.map((need) => (
              <li key={needKey(need)} className="of-paused">
                <Status status="paused" />
                <Link href={runHref(need.run)} className="of-link">{need.title ?? screen.flows.find((f) => f.name === need.flow)?.title ?? need.flow}</Link>
                <span>{need.note}</span>
                <span>Since {ago(need.since, now)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
