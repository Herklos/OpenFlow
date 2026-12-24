// A month of days with entries on them: a grid, or a list of days when narrow. Arrow keys move between days,
// Enter opens one.
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { useViewport } from "../../../openboard/src/theme"
import type { DashboardBlock } from "../../../../src/flow/types.ts"
import { plural } from "../model/format.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { localDay, longDay, monthName, monthOf, monthWeeks, nearestMonth, sameDay, shiftDay, shiftMonth, weekdayName, weekStart } from "../views/model/calendar.ts"

const IN_CELL = 3
const IN_AGENDA = 5

export function Month<E extends { key: string }>({ month, days, draw, onMonth, note, embedded }: {
  /** `YYYY-MM`. */
  month: string
  days: Map<string, E[]>
  /** `tab` is -1 for entries of a day that does not hold the keyboard. */
  draw: (entry: E, tab?: -1) => ReactNode
  onMonth: (month: string) => void
  note?: ReactNode
  embedded?: DashboardBlock["width"]
}) {
  const { isPhone } = useViewport()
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
  const agenda = isPhone || Boolean(embedded && embedded !== "full")
  const show = (next: string) => { if (next !== month) onMonth(next) }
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
  const near = inMonth.length ? undefined : nearestMonth([...days.keys()], month)
  // A block has room for a few days: the ones from today on, else the last ones.
  const ahead = inMonth.filter((d) => d >= today)
  const listed = !embedded ? inMonth : ahead.length ? ahead.slice(0, 4) : inMonth.slice(-4)
  const entry = (item: E, tab?: -1) => <Fragment key={item.key}>{draw(item, tab)}</Fragment>
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <div className="of-cal-head">
          <h2 aria-live="polite">{monthName(month)}</h2>
          <Button small onPress={() => show(shiftMonth(month, -1))} label="Previous month">Previous</Button>
          <Button small onPress={() => { setDay(today); show(monthOf(today)) }}>Today</Button>
          <Button small onPress={() => show(shiftMonth(month, 1))} label="Next month">Next</Button>
        </div>
        {note}
        {!inMonth.length ? <p className="of-note" role="status">Nothing in {monthName(month)}.{near ? <> <Button kind="quiet" small onPress={() => show(near)}>Go to {monthName(near)}</Button></> : null}</p> : null}
        {agenda ? (
          <ul className="of-agenda">
            {listed.map((d) => {
              const entries = days.get(d)!
              return (
                <li key={d}>
                  <h3 className={d === today ? "today" : undefined}>{longDay(d)}{d === today ? ", today" : ""}</h3>
                  {entries.slice(0, IN_AGENDA).map((item) => entry(item))}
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
                      {entries.slice(0, IN_CELL).map((item) => entry(item, here ? undefined : -1))}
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
        <div className="of-cal-day">{(days.get(opened) ?? []).map((item) => entry(item))}</div>
      </Dialog>
    </div>
  )
}
