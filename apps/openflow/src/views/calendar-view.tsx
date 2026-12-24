// Runs on the day they belong to and, outlined, what a schedule will start. A month grid; a list of days when
// narrow. Arrow keys move between days, Enter opens one.
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Link, useRouter } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { DashboardBlock } from "../../../../src/flow/types.ts"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { plural } from "../model/format.ts"
import { statusLook } from "../model/status.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { StatusMark } from "../ui/status"
import { byDay, localDay, longDay, monthName, monthOf, monthWeeks, sameDay, shiftDay, shiftMonth, weekdayName, weekStart, type DayEntry } from "./model/calendar.ts"
import { flowHref, runHref } from "./model/screens.ts"

type Calendar = Extract<ScreenPayload, { type: "calendar" }>
type Titles = Record<string, string>
const IN_CELL = 3
const IN_AGENDA = 5

function Row({ entry, titles, tab }: { entry: DayEntry; titles: Titles; tab?: -1 }) {
  // The link passes tabIndex and title on to its anchor, though its types do not say so.
  const anchor = (title: string) => ({ tabIndex: tab, title }) as object
  if (entry.kind === "plan") {
    const { flow, at } = entry.plan
    const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    const title = titles[flow] ?? flow
    return <Link href={flowHref(flow)} {...anchor(`Planned at ${time}: ${title}`)} className="of-cal-run plan"><span>Planned {time} {title}</span></Link>
  }
  const { run } = entry
  const state = run.waiting ? "waiting" : run.status
  const title = run.title ?? titles[run.flow] ?? run.flow
  return (
    <Link href={runHref(run.run)} {...anchor(`${statusLook(state).label}: ${title}`)} className={run.waiting ? "of-cal-run waiting" : "of-cal-run"}>
      <StatusMark status={state} /><span>{title}</span><span className="of-hidden">, {statusLook(state).label}</span>
    </Link>
  )
}

export function CalendarView({ screen, wanted, embedded }: { screen: Calendar; wanted?: string; embedded?: DashboardBlock["width"] }) {
  const router = useRouter()
  const { isPhone } = useViewport()
  const month = wanted ?? screen.month
  const today = localDay(new Date())
  const start = weekStart(typeof navigator === "undefined" ? "en-GB" : navigator.language)
  const [day, setDay] = useState("")
  const focused = monthOf(day) === month ? day : monthOf(today) === month ? today : `${month}-01`
  const [opened, setOpened] = useState("")
  const grid = useRef<HTMLDivElement>(null)
  const follow = useRef(false)
  useEffect(() => {
    // The month in the address may arrive a render after the day: wait for it.
    if (!follow.current || focused !== day) return
    follow.current = false
    grid.current?.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus()
  }, [focused, day, month])
  const days = byDay(screen.items, screen.planned)
  const titles: Titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const agenda = isPhone || Boolean(embedded && embedded !== "full")
  const show = (next: string) => { if (next !== month) router.setParams({ month: next }) }
  const go = (next: string) => { follow.current = true; setDay(next); show(monthOf(next)) }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = (e.target as HTMLElement).dataset.day
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const column = monthWeeks(month, start).flat().indexOf(focused) % 7
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -column, End: 6 - column }
    if (e.key in steps) { e.preventDefault(); go(shiftDay(focused, steps[e.key]!)) }
    else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); go(sameDay(focused, shiftMonth(month, e.key === "PageUp" ? -1 : 1))) }
    else if ((e.key === "Enter" || e.key === " ") && at && days.get(at)) { e.preventDefault(); setOpened(at) }
  }
  const inMonth = [...days.keys()].filter((d) => monthOf(d) === month).sort()
  // A block has room for a few days: the ones from today on, else the last ones.
  const ahead = inMonth.filter((d) => d >= today)
  const listed = !embedded ? inMonth : ahead.length ? ahead.slice(0, 4) : inMonth.slice(-4)
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <div className="of-cal-head">
          <h2 aria-live="polite">{monthName(month)}</h2>
          <Button small onPress={() => show(shiftMonth(month, -1))} label="Previous month">Previous</Button>
          <Button small onPress={() => { setDay(today); show(monthOf(today)) }}>Today</Button>
          <Button small onPress={() => show(shiftMonth(month, 1))} label="Next month">Next</Button>
        </div>
        {screen.undated ? <p className="of-note">{plural(screen.undated, "run has", "runs have")} no date and {screen.undated === 1 ? "is" : "are"} not shown.</p> : null}
        {!inMonth.length ? <p className="of-note" role="status">Nothing in {monthName(month)}.</p> : null}
        {agenda ? (
          <ul className="of-agenda">
            {listed.map((d) => {
              const entries = days.get(d)!
              return (
                <li key={d}>
                  <h3 className={d === today ? "today" : undefined}>{longDay(d)}{d === today ? ", today" : ""}</h3>
                  {entries.slice(0, IN_AGENDA).map((entry) => <Row key={entry.key} entry={entry} titles={titles} />)}
                  {entries.length > IN_AGENDA ? <Button kind="quiet" small onPress={() => setOpened(d)} label={`${entries.length - IN_AGENDA} more on ${longDay(d)}`}>+{entries.length - IN_AGENDA} more</Button> : null}
                </li>
              )
            })}
          </ul>
        ) : (
          <div ref={grid} className="of-cal" role="grid" aria-label={`${monthName(month)}. Arrow keys move between days, Enter opens one.`} onKeyDown={onKey}>
            <div role="row" className="week names">
              {monthWeeks(month, start)[0]!.map((d) => <span key={d} role="columnheader">{weekdayName(d)}</span>)}
            </div>
            {monthWeeks(month, start).map((week) => (
              <div key={week[0]} role="row" className="week">
                {week.map((d) => {
                  const entries = days.get(d) ?? []
                  const here = d === focused
                  return (
                    <div key={d} role="gridcell" data-day={d} tabIndex={here ? 0 : -1} aria-current={d === today ? "date" : undefined} aria-label={`${longDay(d)}${entries.length ? `, ${plural(entries.length, "item")}` : ""}`} className={`cell${monthOf(d) === month ? "" : " other"}${d === today ? " today" : ""}`} onFocus={() => setDay(d)}>
                      <span className="number">{Number(d.slice(8))}</span>
                      {entries.slice(0, IN_CELL).map((entry) => <Row key={entry.key} entry={entry} titles={titles} tab={here ? undefined : -1} />)}
                      {entries.length > IN_CELL ? <button type="button" className="of-more" tabIndex={here ? 0 : -1} onClick={() => setOpened(d)}>+{entries.length - IN_CELL} more</button> : null}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      <Dialog open={Boolean(opened)} onClose={() => setOpened("")} title={opened ? longDay(opened) : ""} testID="day">
        <div className="of-cal-day">{(days.get(opened) ?? []).map((entry) => <Row key={entry.key} entry={entry} titles={titles} />)}</div>
      </Dialog>
    </div>
  )
}
