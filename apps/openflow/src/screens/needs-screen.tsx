import { useState } from "react"
import { useFlow } from "../api/live.tsx"
import { useMe } from "../api/use-me.ts"
import { isMine, namesOf } from "../model/reader/me.ts"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { TextLink } from "../ui/text"
import { AfterStop, leftByStop } from "../settings/kit/after-stop"
import { FailingPolls } from "../settings/kit/failing-polls"
import { RefusedStarts } from "../settings/kit/refused-starts"
import { StoppedProviders } from "../settings/kit/stopped-providers"
import { WaitingSplit } from "./waiting-list"

export function NeedsScreen() {
  const flow = useFlow()
  const me = useMe()
  const [only, setOnly] = useState(false)
  const mine = flow.needs.filter((n) => isMine(n.request.assignee, me))
  // Offered while it would change the list; to who has not said a name, once a request names somebody.
  const both = mine.length > 0 && mine.length < flow.needs.length
  const shown = only && both ? mine : flow.needs
  const nameless = !flow.info?.people && !namesOf(me).length && flow.needs.some((n) => n.request.assignee)
  const some = flow.needs.length > 0
  const others = flow.info?.me?.id ? flow.needs.length - flow.asked : 0
  return (
    <div className="of-screen">
      <div className="of-bar">
        <div className="name">
          <h1>Waiting for you</h1>
          {flow.asked || others > 0 ? <div className="meta"><span>{flow.asked} to answer{others > 0 ? `, ${others} for others` : mine.length ? `, ${mine.length} for you by name` : ""}</span>{nameless ? <TextLink href="/settings?section=you">Say who you are to see yours first</TextLink> : null}</div> : null}
        </div>
        {both ? <div className="tools"><Button pressed={only} onPress={() => setOnly(!only)}>Mine</Button></div> : null}
      </div>
      {flow.suspended.length || flow.polls.length || flow.refused.length || leftByStop(flow.stop) ? <div className="of-run-stopped"><StoppedProviders /><FailingPolls /><RefusedStarts /><AfterStop /></div> : null}
      {some ? (
        <>
          {flow.needsError ? <div className="of-problem-strip"><LoadError error={flow.needsError} /></div> : null}
          <WaitingSplit needs={shown} />
        </>
      ) : (
        <div className="of-page">
          <div className="of-column">
            {flow.needsError ? <LoadError error={flow.needsError} /> : null}
            {flow.needsLoading ? <Loading /> : null}
            {!flow.needsLoading && !flow.needsError && !flow.suspended.length && !flow.polls.length && !flow.refused.length && !leftByStop(flow.stop) ? <Empty title="Nothing is waiting for you" body="When a flow asks a person to decide, the question appears here." action={<TextLink href="/">See all flows</TextLink>} /> : null}
          </div>
        </div>
      )}
    </div>
  )
}
