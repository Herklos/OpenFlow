import { useState } from "react"
import { Link } from "expo-router"
import type { NeedItem, ScreenCard, ScreenPayload, ValueHead } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useNow } from "../api/use-now.ts"
import { Board } from "../blocks/board"
import { valueText } from "../data/format.ts"
import { DecideForm } from "../forms/decide-form"
import { isLive } from "../model/status.ts"
import { needItem } from "../model/node-text.ts"
import { Empty } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Status } from "../ui/status"
import { cardElapsed, cardNeeds, firstColumn, money, needKey, runHref, stepText } from "./model/screens.ts"

type BoardScreen = Extract<ScreenPayload, { type: "board" }>

function Card({ card, title, heads, several, now, needs, onAnswer }: { card: ScreenCard; title: string; heads: ValueHead[]; several: boolean; now: number; needs: NeedItem[]; onAnswer: () => void }) {
  const values = heads.flatMap((head, i) => { const value = card.values?.[i]; return value === undefined || value === null || value === "" ? [] : [{ head, value }] })
  const step = stepText(card)
  const time = cardElapsed(card, now)
  return (
    <li className={card.waiting ? `of-card waiting${several ? " several" : ""}` : "of-card"}>
      <h3><Link href={runHref(card.run)}>{card.title ?? title}</Link></h3>
      {card.title ? <p className="sub">{title}</p> : null}
      {values.length ? (
        <dl>
          {values.map(({ head, value }, i) => <div key={i}><dt>{head.title}</dt><dd>{valueText(value, head)}</dd></div>)}
        </dl>
      ) : null}
      <p className="state">
        <Status status={card.waiting && card.status !== "paused" ? "waiting" : card.status} size={12} />
        {time ? <span>{time}</span> : null}
        {card.cost_usd ? <span>{money(card.cost_usd)}</span> : null}
      </p>
      {step ? <p className="step">At {step}</p> : null}
      {card.error ? <p className="error">{card.error}</p> : null}
      {needs.length ? <Button small onPress={onAnswer} label={`Answer ${card.title ?? title}`}>Answer</Button> : null}
    </li>
  )
}

export function BoardView({ screen }: { screen: BoardScreen }) {
  const { needs } = useFlow()
  const now = useNow(screen.columns.some((c) => c.cards.some((card) => isLive(card.status))))
  const [answering, setAnswering] = useState("")
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const cards = screen.columns.flatMap((c) => c.cards)
  // One filled card is found at once. Several filled cards are a yellow wall, so they get an edge instead.
  const several = cards.filter((card) => card.waiting).length > 1
  if (!cards.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No runs yet" body="Runs of these flows appear here as cards." /></div></div>
  const open = cards.find((c) => c.run === answering)
  const asked = open ? cardNeeds(open, needs) : []
  const columns = screen.columns.map((c) => ({ ...c, cards: [...c.cards].sort((a, b) => Number(b.waiting) - Number(a.waiting)) }))
  return (
    <>
      <Board columns={columns} keyOf={(card) => card.run} opensOn={firstColumn(screen.columns)} card={(card) => <Card card={card} title={titles[card.flow] ?? card.flow} heads={screen.card ?? []} several={several} now={now} needs={cardNeeds(card, needs)} onAnswer={() => setAnswering(card.run)} />} />
      <Dialog open={Boolean(open) && asked.length > 0} onClose={() => setAnswering("")} title={open ? open.title ?? titles[open.flow] ?? open.flow : ""} testID="answer" wide>
        {asked.map((need) => (
          <div key={needKey(need)} className="of-answer">
            <h3>{need.node_title ?? need.node}{needItem(need)}</h3>
            <DecideForm need={need} />
          </div>
        ))}
      </Dialog>
    </>
  )
}
