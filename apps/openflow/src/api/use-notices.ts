// Tells the reader, through the browser, that something began to wait while the page was not in front.
import { useEffect, useRef } from "react"
import { useRouter, type Href } from "expo-router"
import type { NeedItem, NeedsPayload } from "../../../../src/flow/web/contract.ts"
import { fresh, noticeKey, noticeOf } from "../model/reader/notices.ts"
import { useFlow } from "./live.tsx"
import { useFlowTitles } from "./use-graphs.ts"
import { readLocal, useLocal, writeLocal } from "./use-local.ts"
import { useMe } from "./use-me.ts"

export const NOTICES = "openflow.notices"
const FRONT = "openflow.front"
/** A hidden page has let go of its stream, so it asks. Browsers slow this down to about once a minute. */
const EVERY = 30_000
const BEAT = 5_000

const inFront = () => document.visibilityState === "visible" && document.hasFocus()
/** Another tab of the page may be the one in front. */
const someFront = () => inFront() || Date.now() - Number(readLocal(FRONT)) < BEAT * 2

export const canNotify = (): boolean => typeof Notification !== "undefined"

export function useNotices(): void {
  const on = useLocal(NOTICES) === "on"
  const flow = useFlow()
  const titles = useFlowTitles()
  const me = useMe()
  const router = useRouter()
  const known = useRef<Set<string> | null>(null)
  /** Told and not looked at yet: the next notification counts them in and takes the place of the last. */
  const told = useRef<NeedItem[]>([])
  const shown = useRef<Notification | null>(null)

  const look = (needs: NeedItem[]) => {
    const before = known.current
    known.current = new Set(needs.map(noticeKey))
    if (someFront()) { told.current = []; return }
    if (!before || !on || !canNotify() || Notification.permission !== "granted") return
    const more = fresh(before, needs, me)
    if (!more.length) return
    told.current = [...told.current.filter((n) => known.current!.has(noticeKey(n))), ...more]
    const notice = noticeOf(told.current, titles)
    try {
      // The same tag in every tab: the browser shows one.
      const made = new Notification(notice.title, { body: notice.body, tag: "openflow-waiting" })
      made.onclick = () => { window.focus(); made.close(); router.push(notice.href as Href) }
      shown.current = made
    } catch { /* a phone's browser has the name but needs a service worker */ }
  }
  const latest = useRef(look)
  latest.current = look

  useEffect(() => { if (!flow.needsLoading && !flow.needsError) latest.current(flow.needs) }, [flow.needs, flow.needsLoading, flow.needsError])
  useEffect(() => {
    if (!on) return
    const beat = () => { if (inFront()) writeLocal(FRONT, String(Date.now())) }
    const back = () => { if (!inFront()) return; beat(); told.current = []; shown.current?.close(); shown.current = null }
    const ask = () => {
      if (document.visibilityState !== "hidden") return
      void flow.client.get<NeedsPayload>("/needs").then((found) => latest.current(found.needs), () => undefined)
    }
    back()
    const beats = setInterval(beat, BEAT)
    const asks = setInterval(ask, EVERY)
    window.addEventListener("focus", back)
    return () => { clearInterval(beats); clearInterval(asks); window.removeEventListener("focus", back) }
  }, [on, flow.client])
}
