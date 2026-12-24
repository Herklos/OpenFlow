// Server-sent events over fetch (EventSource cannot send a bearer token), with polling while the stream is down.
import { createSseParser } from "../../../../packages/api/src/live/sse-parser.ts"
import { sleep } from "../../../../packages/api/src/live/poll.ts"
import { decodeStreamEvent, type LiveAction } from "../model/stream.ts"
import type { Fetcher } from "./client.ts"

export type LiveOptions = {
  token: () => string
  signal: AbortSignal
  dispatch: (action: LiveAction) => void
  fetcher?: Fetcher
  pollMs?: number
}

export async function runLive({ token, signal, dispatch, fetcher = (...args) => fetch(...args), pollMs = 4000 }: LiveOptions): Promise<void> {
  let failures = 0
  while (!signal.aborted) {
    try {
      const value = token()
      const res = await fetcher("/api/flow/stream", { headers: value ? { authorization: `Bearer ${value}` } : {}, signal })
      if (res.status === 401 || res.status === 403) {
        dispatch({ type: "connection", connection: "denied" })
        return
      }
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
      const reader = res.body.getReader()
      const parser = createSseParser()
      failures = 0
      dispatch({ type: "connection", connection: "open" })
      for (;;) {
        const { done, value: chunk } = await reader.read()
        if (done) break
        for (const frame of parser.push(chunk)) {
          const event = decodeStreamEvent(frame.event, frame.data)
          if (event) dispatch({ type: "event", event })
        }
      }
    } catch {
      if (signal.aborted) return
    }
    if (signal.aborted) return
    failures++
    dispatch({ type: "connection", connection: "polling" })
    // Poll while waiting to reconnect: every `pollMs`, reconnect attempts backing off to eight polls apart.
    for (let i = 0; i < Math.min(8, 2 ** (failures - 1)) && !signal.aborted; i++) {
      await sleep(pollMs, signal)
      if (!signal.aborted) dispatch({ type: "poll" })
    }
  }
}
