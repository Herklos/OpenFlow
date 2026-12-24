import { useEffect, useRef, useState } from "react"
import type { LogPayload } from "../../../../src/flow/web/contract.ts"
import { query, type ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { appendLog } from "../model/timeline.ts"
import { Switch } from "../ui/field"
import { Row } from "../ui/row"
import { Text } from "../ui/text"

/** The end of a node's log, read by offset and followed while the node runs. */
export function LogTail({ run, node, visit, index, active, revision }: { run: string; node: string; visit: number; index?: number; active: boolean; revision: string }) {
  const { client } = useFlow()
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const [follow, setFollow] = useState(true)
  const offset = useRef(0)
  const box = useRef<HTMLPreElement>(null)
  const key = `${run}/${node}/${visit}/${index ?? ""}`
  useEffect(() => { offset.current = 0; setText(""); setError("") }, [key])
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
  return (
    <section>
      <Row justify="between">
        <h3>Log</h3>
        {active ? <Switch checked={follow} onChange={setFollow} label="Follow" /> : null}
      </Row>
      {error ? <Text size={12} tone="failed" alert>{error}</Text> : null}
      {text
        ? <pre ref={box} className="of-code" aria-label={`Log of ${node}`} tabIndex={0} style={{ maxHeight: 260 }}>{text}</pre>
        : <Text size={13} tone="ink2">{active ? "Waiting for output." : "No log for this visit."}</Text>}
    </section>
  )
}
