// Flows that a trigger did not start: runs had set each other off too many times, or the flow did not take what it was given.
import { useState } from "react"
import type { RefusedStart } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowTitles } from "../../api/use-graphs.ts"
import { dateText } from "../../data/format.ts"
import { Button } from "../../ui/button"
import { TextLink } from "../../ui/text"
import { StateWord } from "./state-word"
import "../../styles/settings.css"

function Refused({ start, title }: { start: RefusedStart; title: string }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const act = async (send: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setError("")
    try {
      await send()
      flow.say(done)
      flow.refresh()
    } catch (problem) {
      setError((problem as ApiError).message)
    }
    setBusy(false)
  }
  const begin = () => act(() => flow.client.gesture({ type: "start", flow: start.flow, inputs: start.inputs, trigger: "manual" }), `Started ${title}.`)
  const leave = () => act(() => flow.client.post("/refused/leave", { flow: start.flow, at: start.at }), `${title} is not started.`)
  return (
    <li className="of-stopped">
      <div>
        <p className="title">{title}{start.record ? ` for ${start.record}` : ""} <StateWord mark="failed" word="Not started" /></p>
        {start.after ? <>
          <p>Flows started each other too many times: {start.why}. If they go round in a circle, change one of them. If the work is as it should be, start it here and it goes on.</p>
          <p className="more"><TextLink href={`/run?id=${encodeURIComponent(start.after)}`}>The run before it</TextLink> ended this chain on {dateText(start.at, "datetime")}. This note goes after a week, or when you leave it.</p>
        </> : <>
          <p>It was due to start by itself and could not: {start.why}. Put that right in the flow or its trigger, then start it here.</p>
          <p className="more"><TextLink href={`/flow?name=${encodeURIComponent(start.flow)}`}>Open the flow</TextLink>. This was on {dateText(start.at, "datetime")}. This note goes after a week, or when you leave it.</p>
        </>}
        {error ? <p className="wrong" role="alert">{error}</p> : null}
      </div>
      <div className="of-actions">
        <Button busy={busy} disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => { void begin() }}>Start it</Button>
        <Button kind="quiet" disabled={busy || Boolean(flow.locked)} title={flow.locked || undefined} onPress={() => { void leave() }}>Leave it</Button>
      </div>
    </li>
  )
}

export function RefusedStarts() {
  const { refused } = useFlow()
  const titles = useFlowTitles()
  if (!refused.length) return null
  return <ul className="of-list" aria-label="Flows that were not started">{refused.map((one) => <Refused key={`${one.flow} ${one.at} ${JSON.stringify(one.inputs)}`} start={one} title={titles[one.flow] ?? one.flow} />)}</ul>
}
