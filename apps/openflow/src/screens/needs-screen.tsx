import { useFlow } from "../api/live.tsx"
import { Empty, Loading, LoadError } from "../ui/banner"
import { TextLink } from "../ui/text"
import { StoppedProviders } from "../settings/kit/stopped-providers"
import { WaitingSplit } from "./waiting-list"

export function NeedsScreen() {
  const flow = useFlow()
  const some = flow.needs.length > 0
  return (
    <div className="of-screen">
      <div className="of-bar">
        <div className="name">
          <h1>Waiting for you</h1>
          {some ? <div className="meta"><span>{flow.needs.length} to answer</span></div> : null}
        </div>
      </div>
      {flow.suspended.length ? <div className="of-run-stopped"><StoppedProviders /></div> : null}
      {some ? (
        <>
          {flow.needsError ? <div className="of-problem-strip"><LoadError error={flow.needsError} /></div> : null}
          <WaitingSplit needs={flow.needs} />
        </>
      ) : (
        <div className="of-page">
          <div className="of-column">
            {flow.needsError ? <LoadError error={flow.needsError} /> : null}
            {flow.needsLoading ? <Loading /> : null}
            {!flow.needsLoading && !flow.needsError && !flow.suspended.length ? <Empty title="Nothing is waiting for you" body="When a flow asks a person to decide, the question appears here." action={<TextLink href="/">See all flows</TextLink>} /> : null}
          </div>
        </div>
      )}
    </div>
  )
}
