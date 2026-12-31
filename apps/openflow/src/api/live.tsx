import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react"
import type { InfoPayload, NeedItem, NeedsPayload, PollProblem, RefusedStart, SuspendedProvider } from "../../../../src/flow/web/contract.ts"
import { initialLive, liveReducer, flowsKey, type LiveState } from "../model/stream.ts"
import { withHeld } from "../screens/model/held.ts"
import { createClient, type ApiError, type Client } from "./client.ts"
import { forMe } from "../../../../src/flow/people/may.ts"
import { runLive } from "./live-loop.ts"
import { onOtherTab, readToken } from "./token.ts"
import { useResource } from "./use-resource.ts"

export type Flow = {
  client: Client
  live: LiveState
  info?: InfoPayload
  infoError?: ApiError
  /** What waits, with the conversations that are open on the page: they stay while the agent answers. */
  needs: NeedItem[]
  /** How many wait for a person right now: for the one signed in, when somebody is. */
  asked: number
  /** Keeps a request in `needs` until the function it gives is called. */
  hold: (need: NeedItem) => () => void
  /** Providers that stopped and wait for a person. */
  suspended: SuspendedProvider[]
  /** Services that are asked for new items and have not answered three times or more. */
  polls: PollProblem[]
  /** Starts that a trigger did not make: its chain went on too long. */
  refused: RefusedStart[]
  /** What a stop of the host left: runs and files it could not read, and when it was away. */
  stop: Pick<NeedsPayload, "damaged" | "lost" | "restart">
  needsError?: ApiError
  needsLoading: boolean
  hostRunning: boolean
  /** Why actions are off, or "" when they work. */
  blocked: string
  /** The same for what only a manager may change: flows, settings and people. */
  locked: string
  notice: string
  say: (text: string) => void
  refresh: () => void
}

const Context = createContext<Flow | null>(null)
const client = createClient(readToken)

export function FlowProvider({ children }: { children: ReactNode }) {
  const [live, dispatch] = useReducer(liveReducer, initialLive)
  const [notice, setNotice] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    // A hidden page lets go of its stream: browsers allow only a few connections per host across all tabs.
    let stop: AbortController | null = null
    const sync = (hidden: boolean) => {
      if (hidden) { stop?.abort(); stop = null }
      else if (!stop) {
        stop = new AbortController()
        void runLive({ token: readToken, signal: stop.signal, dispatch })
      }
    }
    const visibility = () => sync(document.visibilityState === "hidden")
    const leave = () => sync(true)
    // A new address with a token, opened in this tab, only changes the fragment.
    const rehash = () => { if (window.location.hash.includes("t=")) { readToken(); sync(true); visibility() } }
    window.addEventListener("hashchange", rehash)
    window.addEventListener("storage", onOtherTab)
    visibility()
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("pagehide", leave)
    window.addEventListener("pageshow", visibility)
    return () => {
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("pagehide", leave)
      window.removeEventListener("pageshow", visibility)
      window.removeEventListener("hashchange", rehash)
      window.removeEventListener("storage", onOtherTab)
      sync(true)
    }
  }, [])
  const info = useResource<InfoPayload>(client, "/info", `${live.all}`)
  const needs = useResource<NeedsPayload>(client, "/needs", flowsKey(live))
  const [held, setHeld] = useState<NeedItem[]>([])
  const hold = useMemo(() => (need: NeedItem) => {
    setHeld((all) => [...all, need])
    return () => setHeld((all) => all.filter((n) => n !== need))
  }, [])
  const say = useMemo(() => (text: string) => {
    setNotice(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setNotice(""), 6000)
  }, [])
  const hostRunning = live.host ?? info.data?.host.running ?? true
  const blocked = !info.data ? "Still connecting." : info.data.write ? "" : "This page is read-only."
  const locked = blocked || (info.data?.me && !info.data.me.manage ? "Only a manager may change this." : "")
  const value: Flow = {
    client, live, hostRunning, blocked, locked, notice, say,
    info: info.data, infoError: info.error,
    needs: withHeld(needs.data?.needs ?? [], held), asked: (needs.data?.needs ?? []).filter((n) => !info.data?.people || !info.data.me?.id || forMe(info.data.people, n.request, info.data.me.id)).length, hold, suspended: needs.data?.suspended ?? [], polls: needs.data?.polls ?? [], refused: needs.data?.refused ?? [], stop: needs.data ?? {}, needsError: needs.error, needsLoading: needs.loading,
    refresh: () => dispatch({ type: "poll" }),
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useFlow(): Flow {
  const value = useContext(Context)
  if (!value) throw new Error("useFlow must be used within FlowProvider")
  return value
}
