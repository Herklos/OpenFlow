import { useFlow } from "../api/live.tsx"
import { Empty, Loading, LoadError } from "../ui/banner"
import { TextLink } from "../ui/text"
import { WaitingList } from "./waiting-list"

export function NeedsScreen() {
  const flow = useFlow()
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-waiting">
          <div className="of-section-head"><h1 id="h-waiting">Waiting for you</h1></div>
          {flow.needsError ? <LoadError error={flow.needsError} /> : null}
          {flow.needsLoading && !flow.needs.length ? <Loading /> : null}
          {!flow.needsLoading && !flow.needsError && !flow.needs.length ? <Empty title="Nothing is waiting for you" body="When a flow asks a person to decide, the question appears here." action={<TextLink href="/">See all flows</TextLink>} /> : null}
          {flow.needs.length ? <WaitingList needs={flow.needs} /> : null}
        </section>
      </div>
    </div>
  )
}
