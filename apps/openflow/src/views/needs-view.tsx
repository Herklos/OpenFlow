import { useEffect, useRef, useState } from "react"
import { Link } from "expo-router"
import type { ScreenNeed, ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useNow } from "../api/use-now.ts"
import { ago } from "../model/format.ts"
import { WaitingList, WaitingSplit } from "../screens/waiting-list"
import { Empty, Loading } from "../ui/banner"
import { Status } from "../ui/status"
import { needKey, runHref, splitNeeds } from "./model/screens.ts"

type Screen = Extract<ScreenPayload, { type: "needs" }>

function Paused({ screen, paused }: { screen: Screen; paused: ScreenNeed[] }) {
  const now = useNow()
  if (!paused.length) return null
  return (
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
  )
}

/** Side by side needs room of its own: inside a dashboard block the rows open in place instead. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState<boolean | null>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const watch = new ResizeObserver(([entry]) => setWide(entry!.contentRect.width >= 760))
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  return { ref, wide }
}

export function NeedsView({ screen }: { screen: Screen }) {
  const flow = useFlow()
  const { ref, wide } = useRoom()
  const { asked, paused } = splitNeeds(screen.needs, flow.needs)
  const split = wide === true && asked.length > 0
  return (
    <div ref={ref} className={split ? "of-needs-view split" : "of-view-scroll"}>
      {wide === null ? null : split ? (
        <WaitingSplit needs={asked} after={<Paused screen={screen} paused={paused} />} />
      ) : (
        <div className="of-column">
          {!screen.needs.length ? <Empty title="Nothing is waiting for you" body="When a flow here asks a person to decide, the question appears." /> : null}
          {screen.needs.length && !asked.length && !paused.length ? <Loading /> : null}
          {asked.length ? <WaitingList needs={asked} /> : null}
          <Paused screen={screen} paused={paused} />
        </div>
      )}
    </div>
  )
}
