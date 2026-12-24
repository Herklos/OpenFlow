import { Link } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useNow } from "../api/use-now.ts"
import { statusLook, isLive } from "../model/status.ts"
import { Empty } from "../ui/banner"
import { StatusMark } from "../ui/status"
import { barBox, cardElapsed, nowPosition, runHref, ticks, timeAxis } from "./model/screens.ts"

type Timeline = Extract<ScreenPayload, { type: "timeline" }>

export function TimelineView({ screen }: { screen: Timeline }) {
  const { isPhone } = useViewport()
  const live = screen.bars.some((b) => isLive(b.status))
  const now = useNow(live)
  if (!screen.bars.length) return <div className="of-view-scroll"><div className="of-column"><Empty title={`No runs in the last ${screen.days} days`} /></div></div>
  const axis = timeAxis(screen.bars, screen.from, live ? new Date(Math.max(now, Date.parse(screen.to))).toISOString() : screen.to)
  const marks = ticks(axis, isPhone ? 3 : 7)
  const at = nowPosition(axis)
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const grid = (
    <>
      {marks.map((tick) => <span key={tick.at} className="grid" style={{ left: `${tick.at}%` }} />)}
      <span className="now" style={{ left: `${at}%` }} />
    </>
  )
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <div className="of-list of-time">
          <div className="of-time-axis" aria-hidden="true">
            <span />
            <span className="lane">
              {marks.filter((t) => t.at < at - 9).map((tick) => <span key={tick.at} className="tick" style={{ left: `${tick.at}%` }}>{tick.label}</span>)}
              <span className="tick now-word" style={{ left: `${at}%` }}>Now</span>
            </span>
            <span />
          </div>
          <ul aria-label="Runs over time">
            {screen.bars.map((card) => {
              const box = barBox(card, axis)
              const state = card.waiting ? "waiting" : card.status
              const title = card.title ?? titles[card.flow] ?? card.flow
              const time = cardElapsed(card, now)
              const began = new Date(card.started_at ?? card.created_at).toLocaleString("en-GB")
              return (
                <li key={card.run}>
                  <Link href={runHref(card.run)} className="of-time-row">
                    <span className="name" title={title}><StatusMark status={state} /><span>{title}</span><span className="of-hidden">, {statusLook(state).label}, started {began}, </span></span>
                    <span className="lane" title={`${statusLook(state).label}, ${began}`}>
                      {grid}
                      <span className={`bar st-${state}`} style={{ left: `${box.left}%`, width: `${box.width}%` }} />
                    </span>
                    <span className="time">{time}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
        {screen.total > screen.bars.length ? <p className="of-note">The newest {screen.bars.length} of {screen.total} runs are shown.</p> : null}
      </div>
    </div>
  )
}
