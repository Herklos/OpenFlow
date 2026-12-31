// What a stop of the computer or of OpenFlow left: runs it can not carry on, files it could not read, and how long it was away.
import { useState } from "react"
import { restartWords } from "../../../../../src/flow/down/words.ts"
import type { LostState } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowTitles } from "../../api/use-graphs.ts"
import { dateText } from "../../data/format.ts"
import { Button } from "../../ui/button"
import { StateWord } from "./state-word"
import "../../styles/settings.css"

const when = (at: string) => dateText(at, "datetime") ?? at

function Lost({ one }: { one: LostState }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const leave = async () => {
    setBusy(true)
    setError("")
    try {
      await flow.client.post("/refused/leave", { file: one.file })
      flow.say("Noted.")
      flow.refresh()
    } catch (problem) {
      setError((problem as ApiError).message)
    }
    setBusy(false)
  }
  return (
    <li className="of-stopped">
      <div>
        <p className="title">{one.file} <StateWord mark="failed" word="Lost" /></p>
        <p>OpenFlow could not read what it had noted there, so it started anew: {one.means}. Look whether something is missing.</p>
        <p className="more">This was on {when(one.at)}. The old file is still in .flows/state until you say that you have seen this.</p>
        {error ? <p className="wrong" role="alert">{error}</p> : null}
      </div>
      <div className="of-actions">
        <Button busy={busy} disabled={Boolean(flow.locked)} title={flow.locked || undefined} onPress={() => { void leave() }}>I have seen it</Button>
      </div>
    </li>
  )
}

export const leftByStop = ({ damaged = [], lost = [] }: ReturnType<typeof useFlow>["stop"]) => damaged.length + lost.length

export function AfterStop() {
  const { stop } = useFlow()
  const titles = useFlowTitles()
  if (!leftByStop(stop)) return null
  return (
    <ul className="of-list" aria-label="What a stop left">
      {(stop.damaged ?? []).map((one) => (
        <li key={one.run} className="of-stopped">
          <div>
            <p className="title">{one.flow ? titles[one.flow] ?? one.flow : one.run} <StateWord mark="failed" word="Not carried on" /></p>
            <p>The journal of this run is damaged, so OpenFlow does not go on with it: {one.why}. Stop OpenFlow, then cut the journal at its last good line with <code>openflow repair {one.run}</code>. The run is then paused, and you decide.</p>
          </div>
        </li>
      ))}
      {(stop.lost ?? []).map((one) => <Lost key={`${one.file} ${one.at}`} one={one} />)}
    </ul>
  )
}

/** For a day after it. */
export function LastStop() {
  const { restart } = useFlow().stop
  return restart ? <p className="note" role="note">Last stop: {restartWords(restart, when)}.</p> : null
}
