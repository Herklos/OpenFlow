// What waits for a person, as short rows. One is answered at a time: in place, or beside the list.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { Link } from "expo-router"
import type { RunState } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlowTitles, useRunStates } from "../api/use-graphs.ts"
import { useMe } from "../api/use-local.ts"
import { useNow } from "../api/use-now.ts"
import { DecideForm } from "../forms/decide-form"
import { Strip } from "../graph/strip"
import { autoText, dueInfo, sortNeeds } from "./model/due.ts"
import { ago } from "../model/format.ts"
import { isMine, mineFirst } from "../model/reader/me.ts"
import { StatusMark } from "../ui/status"
import { Split, useSplitWide } from "../blocks/split"
import { needAbout, needItem, nodeTitle } from "../model/node-text.ts"
import { TextLink } from "../ui/text"
import "../styles/domains.css"

/** `since` tells a second question of the same step, after a loop, from the one already answered. */
const keyOf = (n: NeedItem) => `${n.run}/${n.node}/${n.index ?? ""}/${n.request.since}`
const hrefOf = (n: NeedItem) => `/run?id=${encodeURIComponent(n.run)}&node=${encodeURIComponent(n.node)}` as const
const stepName = (n: NeedItem) => `${nodeTitle({ id: n.node, title: n.node_title })}${needItem(n)}`
const leftText = (count: number) => (count ? `Answered. ${count} left.` : "Answered. Nothing else is waiting.")

/** What is for the reader first, then as `sortNeeds` puts them. */
function useSorted(asked: NeedItem[]): NeedItem[] {
  const me = useMe()
  return mineFirst(sortNeeds(asked, useNow()), (need) => isMine(need.request.assignee, me))
}

/**
 * More than eight are easier to read under their flow; the oldest still comes first in each. Once a list is grouped
 * it stays so, with the flows in the same order, or every answer would move the rows that are left.
 */
function useGrouped(needs: NeedItem[]): [string, NeedItem[]][] {
  const [flows, setFlows] = useState<string[]>([])
  const missing = needs.length > 8 || flows.length ? [...new Set(needs.map((n) => n.flow))].filter((f) => !flows.includes(f)) : []
  const all = missing.length ? [...flows, ...missing] : flows
  if (missing.length) setFlows(all)
  if (!all.length) return [["", needs]]
  return all.map((flow): [string, NeedItem[]] => [flow, needs.filter((n) => n.flow === flow)]).filter(([, list]) => list.length)
}

/** Which requests were answered here, and which one comes after. */
function useAnswered(order: NeedItem[]) {
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set())
  const pending = order.filter((n) => !done.has(keyOf(n)))
  const answered = (key: string): string | null => {
    const at = order.findIndex((n) => keyOf(n) === key)
    const next = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))].find((n) => keyOf(n) !== key && !done.has(keyOf(n)))
    setDone((prev) => new Set(prev).add(key))
    return next ? keyOf(next) : null
  }
  return { done, pending, answered }
}

/** j, k and the arrows walk the rows. Enter opens, as on any button. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const row = e.target as HTMLElement
  if (!row.matches("[data-row]") || e.metaKey || e.ctrlKey || e.altKey) return
  const step = e.key === "j" || e.key === "ArrowDown" ? 1 : e.key === "k" || e.key === "ArrowUp" ? -1 : 0
  if (!step) return
  e.preventDefault()
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row]:not(:disabled)")]
  rows[Math.min(rows.length - 1, Math.max(0, rows.indexOf(row) + step))]?.focus()
}

type RowProps = { need: NeedItem; me: string; state?: RunState; flowTitle: string; grouped: boolean; now: number; open: boolean; sent: boolean; expands: boolean; onPress: () => void }

/** `grouped`: the flow is the heading above, so the row does not repeat it. */
function Row({ need, me, state, flowTitle, grouped, now, open, sent, expands, onPress }: RowProps) {
  const run = need.title ?? state?.def.title ?? flowTitle
  const due = sent ? undefined : dueInfo(need.request, now)
  const auto = sent ? undefined : autoText(need.request, now)
  const who = need.request.assignee
  // Items of one step, and runs with no title of their own, would all read the same.
  const about = need.index !== undefined && !need.request.picking || !need.title ? needAbout(need) : ""
  return (
    <button type="button" className="of-wrow" data-row={keyOf(need)} disabled={sent} aria-expanded={expands ? open : undefined} aria-current={!expands && open ? "true" : undefined} onClick={onPress}>
      {sent ? <StatusMark status="succeeded" size={14} /> : <StatusMark status={need.request.kind === "interrupted" ? "interrupted" : "waiting"} size={14} />}
      <span className="what">
        <span className="step">{run}</span>
        <span className={about ? "sub about" : "sub"}><span>{about || stepName(need)}</span>{grouped || run === flowTitle ? null : <span>{flowTitle}</span>}</span>
        {who || due || auto ? (
          <span className="of-asked">
            {due ? <span className={due.late ? "late" : undefined} title={due.title}>{due.text}</span> : null}
            {who ? <span>{isMine(who, me) ? "For you" : `For ${who}`}</span> : null}
            {auto ? <span>{auto}</span> : null}
          </span>
        ) : null}
      </span>
      <span className="drawing">{state ? <Strip def={state.def} run={state} width={160} /> : null}</span>
      <span className="age">{sent ? "Sent" : ago(need.request.since, now)}</span>
    </button>
  )
}

function Question({ need, onDone, title }: { need: NeedItem; onDone: () => void; title?: string }) {
  return (
    <div className="of-question">
      {title ? <h2 tabIndex={-1}>{title}</h2> : null}
      {title && title !== stepName(need) ? <p className="note">{stepName(need)}</p> : null}
      {need.request.kind === "interrupted" ? <p className="note">The host stopped while this step was running.</p> : null}
      <DecideForm need={need} listed onDone={onDone} />
      <TextLink href={hrefOf(need)}>Open the run</TextLink>
    </div>
  )
}

function useRows(needs: NeedItem[]) {
  const now = useNow()
  const me = useMe()
  const states = useRunStates([...new Set(needs.map((n) => n.run))])
  const titles = useFlowTitles()
  return { now, me, states, title: (flow: string) => titles[flow] ?? flow }
}

/** Rows that open in place. With one or two, the first is open already. */
export function WaitingList({ needs: asked, limit, more }: { needs: NeedItem[]; limit?: number; more?: string }) {
  const needs = useSorted(asked)
  const shown = limit ? needs.slice(0, limit) : needs
  const groups = useGrouped(shown)
  const order = groups.flatMap(([, list]) => list)
  const { done, pending, answered } = useAnswered(order)
  const [opened, setOpened] = useState<string | null | undefined>(undefined)
  const [told, setTold] = useState("")
  const box = useRef<HTMLDivElement>(null)
  const { now, me, states, title } = useRows(shown)
  const wanted = opened === undefined ? (needs.length <= 2 ? keyOf(order[0] ?? needs[0]!) : null) : opened
  const open = wanted && !done.has(wanted) ? wanted : null
  const finish = (key: string) => {
    const next = answered(key)
    setOpened(next)
    setTold(leftText(needs.filter((n) => keyOf(n) !== key && !done.has(keyOf(n))).length))
    // The form that had focus goes away with its row.
    requestAnimationFrame(() => [...(box.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find((el) => el.dataset.row === next)?.focus())
  }
  return (
    <div ref={box} className="of-waiting" onKeyDown={walk}>
      {told ? <p className="of-waiting-left" role="status">{told}</p> : null}
      {groups.map(([flow, list]) => (
        <div key={flow || "all"}>
          {flow ? <h3 className="of-waiting-group">{title(flow)}</h3> : null}
          <ul className="of-list">
            {list.map((need) => {
              const key = keyOf(need)
              return (
                <li key={key}>
                  <Row need={need} me={me} state={states[need.run]} flowTitle={title(need.flow)} grouped={Boolean(flow)} now={now} expands open={open === key} sent={done.has(key)} onPress={() => setOpened(open === key ? null : key)} />
                  {open === key ? <Question need={need} onDone={() => finish(key)} /> : null}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {limit && needs.length > limit && more ? <Link href={more as "/needs"} className="of-link of-waiting-more">See all {needs.length}</Link> : null}
      {!pending.length && limit && needs.length > limit ? <p className="of-waiting-left">These are sent. The next ones appear in a moment.</p> : null}
    </div>
  )
}

/** Rows on the left, the question on the right; an answer moves on to the next. `after` sits under the rows. */
export function WaitingSplit({ needs: asked, after }: { needs: NeedItem[]; after?: ReactNode }) {
  const needs = useSorted(asked)
  const groups = useGrouped(needs)
  const order = groups.flatMap(([, list]) => list)
  const { done, pending, answered } = useAnswered(order)
  const wide = useSplitWide()
  const [picked, setPicked] = useState<string | null>(null)
  const [told, setTold] = useState("")
  const box = useRef<HTMLDivElement>(null)
  const { now, me, states, title } = useRows(needs)
  const chosen = pending.find((n) => keyOf(n) === picked)
  // Side by side something is always shown; on a phone only what was picked, or the next after it.
  const current = chosen ?? (wide || picked !== null ? pending[0] : undefined)
  const finish = (key: string) => {
    const next = answered(key)
    setPicked(next)
    setTold(leftText(pending.filter((n) => keyOf(n) !== key).length))
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(".of-question h2")?.focus())
  }
  const list = (
    <div className="of-waiting split" onKeyDown={walk}>
      {groups.map(([flow, items]) => (
        <div key={flow || "all"}>
          {flow ? <h2 className="of-waiting-group">{title(flow)}</h2> : null}
          <ul>
            {items.map((need) => {
              const key = keyOf(need)
              return (
                <li key={key}>
                  <Row need={need} me={me} state={states[need.run]} flowTitle={title(need.flow)} grouped={Boolean(flow)} now={now} expands={false} open={Boolean(current) && keyOf(current!) === key} sent={done.has(key)} onPress={() => setPicked(key)} />
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {after}
    </div>
  )
  return (
    <div ref={box} className="of-waiting-split">
      {told ? <p className="of-waiting-left" role="status">{told}</p> : null}
      <Split label="Waiting requests" list={list} onBack={() => setPicked(null)} detail={current ? <Question key={keyOf(current)} need={current} title={current.title ?? title(current.flow)} onDone={() => finish(keyOf(current))} /> : null} />
    </div>
  )
}
