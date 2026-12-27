import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import type { Json } from "../../../../src/flow/types.ts"
import type { LogPayload } from "../../../../src/flow/web/contract.ts"
import { query, type ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useNow } from "../api/use-now.ts"
import { duration, usageText } from "../model/format.ts"
import { appendLog, logAdds } from "../model/timeline.ts"
import { Button } from "../ui/button"
import { Switch } from "../ui/field"
import { Row } from "../ui/row"
import { Text } from "../ui/text"
import { agentAdds, agentLog, callRefused, usedSoFar } from "./model/agent-log.ts"
import { AgentLog } from "./run/agent-log"

/** A model that thinks or writes at length shows nothing until a part is whole: say so before it looks stuck. */
const QUIET_MS = 30_000

/** What a person wants to know while an agent is at work: what it costs so far, and why nothing moves. */
function Quiet({ at, log }: { at: string; log: string }) {
  const now = useNow(true)
  const quiet = now - Date.parse(at)
  const used = usedSoFar(log)
  const refused = callRefused(log)
  return (
    <>
      {used ? <p className="of-agent-quiet">So far: {usageText(used)}.</p> : null}
      {refused
        ? <p className="of-agent-quiet strong">The provider refuses calls for now. {refused.at > now ? `Try ${refused.n} comes in ${duration(refused.at - now + 999)}.` : `Try ${refused.n} is under way.`}</p>
        : quiet < QUIET_MS ? null : <p className="of-agent-quiet">Nothing new for {duration(quiet)}. A model shows each part once it is whole, so a long one takes time.</p>}
    </>
  )
}

/** The end of a node's log, read by offset and followed while the node runs. */
export function LogTail({ run, node, visit, index, active, revision, output, agent = false }: { /** The log of an agent, drawn as what it said and did. */ agent?: boolean; run: string; node: string; visit: number; index?: number; active: boolean; revision: string; output?: Json }) {
  const { client } = useFlow()
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const [follow, setFollow] = useState(true)
  const [loaded, setRead] = useState(false)
  const [raw, setRaw] = useState(false)
  const [at, setAt] = useState<string>()
  const offset = useRef(0)
  const box = useRef<HTMLElement>(null)
  const key = `${run}/${node}/${visit}/${index ?? ""}`
  useEffect(() => { offset.current = 0; setText(""); setError(""); setRead(false) }, [key])
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      try {
        const part = await client.get<LogPayload>(`/runs/${encodeURIComponent(run)}/log${query({ node, visit, index, offset: offset.current })}`)
        if (stopped) return
        // A character still being written leaves bytes behind that cannot be read yet: wait for them.
        const moved = part.next > offset.current
        offset.current = part.next
        if (part.text) setText((have) => appendLog(have, part.text))
        setError("")
        setRead(true)
        if (part.at) setAt(part.at)
        if (moved && part.next < part.size) timer = setTimeout(read, 0)
        else if (active) timer = setTimeout(read, 2000)
      } catch (failure) {
        if (!stopped && (failure as ApiError).status !== 404) setError((failure as ApiError).message)
        if (!stopped && active) timer = setTimeout(read, 4000)
      }
    }
    void read()
    return () => { stopped = true; clearTimeout(timer) }
  }, [client, key, active, revision])
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [text, follow])
  const entries = useMemo(() => (agent ? agentLog(text) : null), [agent, text])
  if (!active && agent && loaded && !text && !error) return null
  // A finished step's log is shown only when it says more than the output above it.
  if (!active && output !== undefined && !error && (!loaded || (entries ? !agentAdds(entries, output) : !logAdds(text, output)))) return null
  return (
    <section>
      <Row justify="between">
        <h3>{agent ? "What it did" : "Log"}</h3>
        {active ? <Switch checked={follow} onChange={setFollow} label="Follow" /> : null}
      </Row>
      {error ? <Text size={12} tone="failed" alert>{error}</Text> : null}
      {entries && !raw
        ? entries.length ? <section ref={box} className="of-agent-box" aria-label={`What ${node} did`} tabIndex={0}><AgentLog entries={entries} answered={output !== undefined} /></section> : <Text size={13} tone="ink2">{active ? "The model has the question. What it says and does comes here." : "It left no words of its own."}</Text>
        : text
        ? <pre ref={box as RefObject<HTMLPreElement>} className="of-code" aria-label={`Log of ${node}`} tabIndex={0} style={{ maxHeight: 260 }}>{text}</pre>
        : <Text size={13} tone="ink2">{active ? "Waiting for output." : "No log for this visit."}</Text>}
      {active && entries && at ? <Quiet at={at} log={text} /> : null}
      {entries ? <Button kind="quiet" small pressed={raw} onPress={() => setRaw(!raw)}>Show raw log</Button> : null}
    </section>
  )
}
