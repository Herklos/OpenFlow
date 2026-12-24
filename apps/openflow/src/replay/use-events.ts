// The journal of one run, loaded once and then only what is new.
import { useEffect, useRef, useState } from "react"
import type { FlowEvent, RunState } from "../../../../src/flow/types.ts"
import type { EventsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { Replayer } from "./model/state.ts"

export type Journal = { replayer: Replayer; events: FlowEvent[]; error: string; retry: () => void }

export function useEvents(run: RunState): Journal {
  const { client } = useFlow()
  const held = useRef({ id: run.id, replayer: new Replayer() })
  if (held.current.id !== run.id) held.current = { id: run.id, replayer: new Replayer() }
  const replayer = held.current.replayer
  const [, setVersion] = useState(0)
  const [failed, setFailed] = useState({ id: "", message: "" })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    const last = replayer.events[replayer.events.length - 1]?.seq
    if (last !== undefined && last >= run.seq) return
    let stopped = false
    client.get<EventsPayload>(`/runs/${encodeURIComponent(run.id)}/events${last === undefined ? "" : `?after=${last}`}`).then(
      (data) => {
        if (stopped) return
        replayer.append(data.events)
        setFailed({ id: run.id, message: "" })
        setVersion((v) => v + 1)
      },
      (error: Error) => { if (!stopped) setFailed({ id: run.id, message: error.message }) },
    )
    return () => { stopped = true }
  }, [client, replayer, run.id, run.seq, tries])
  return { replayer, events: replayer.events, error: failed.id === run.id ? failed.message : "", retry: () => setTries((n) => n + 1) }
}
