// A month of days with entries on them, and bars for what lasts several days: a grid, or a list of days when narrow. Arrow keys move between days,
// Enter opens one.
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { useViewport } from "../../../openboard/src/theme"
import type { DashboardBlock } from "../../../../src/flow/types.ts"
import { plural } from "../model/format.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { localDay, longDay, monthName, monthOf, monthWeeks, nearestMonth, sameDay, shiftDay, shiftMonth, weekdayName, weekStart } from "../views/model/calendar.ts"
import { covers, inOrder, stayDays, weekBars, type Stay } from "../views/model/stays.ts"

const IN_CELL = 3
const IN_AGENDA = 5
/** Bars that lie under each other before the rest is behind "more". */
const LANES = 5
const LANE_PX = 24

/** What the drawing of a stay is told: its days, and whether this piece goes on in the week before or after. */
export type Lasting = { from: string; to: string; before?: boolean; after?: boolean }

export function Month<E extends { key: string }>({ month, days, stays = [], draw, onMonth, note, embedded }: {
  /** `YYYY-MM`. */
  month: string
  days: Map<string, E[]>
  /** Entries that last from one day to another. */
  stays?: Stay<E>[]
  /** `tab` is -1 for entries of a day that does not hold the keyboard. */
  draw: (entry: E, tab?: -1, lasting?: Lasting) => ReactNode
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
  const allOn = (d: string): [E, Lasting?][] => [...stays.filter((s) => covers(s, d)).sort(inOrder).map((s): [E, Lasting] => [s.entry, s]), ...(days.get(d) ?? []).map((e): [E] => [e])]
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
    else if ((e.key === "Enter" || e.key === " ") && at && allOn(at).length) { e.preventDefault(); setOpened(at) }
  }
  // A block starts at today, so what began before and still lasts is listed there.
  const lasting = stayDays(stays, month, embedded && monthOf(today) === month ? today : undefined)
  const inMonth = [...new Set([...[...days.keys()].filter((d) => monthOf(d) === month), ...lasting.keys()])].sort()
  const near = inMonth.length ? undefined : nearestMonth([...days.keys(), ...stays.flatMap((s) => [s.from, s.to])], month)
  // A block has room for a few days: the ones from today on, else the last ones.
  const ahead = inMonth.filter((d) => d >= today)
  const listed = !embedded ? inMonth : ahead.length ? ahead.slice(0, 4) : inMonth.slice(-4)
  const entry = (item: E, tab?: -1, stay?: Lasting) => <Fragment key={item.key}>{draw(item, tab, stay)}</Fragment>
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
              const entries: [E, Lasting?][] = [...(lasting.get(d) ?? []).map((s): [E, Lasting] => [s.entry, s]), ...(days.get(d) ?? []).map((e): [E] => [e])]
              return (
                <li key={d}>
                  <h3 className={d === today ? "today" : undefined}>{longDay(d)}{d === today ? ", today" : ""}</h3>
                  {entries.slice(0, IN_AGENDA).map(([item, stay]) => entry(item, undefined, stay))}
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
            {monthWeeks(month, start).map((week) => {
              const bars = weekBars(week, stays)
              return (
              <div key={week[0]} role="row" className="week">
                {week.map((d, column) => {
                  const entries = days.get(d) ?? []
                  const here = d === focused
                  const over = bars.filter((b) => b.column <= column && column < b.column + b.span)
                  const lanes = Math.max(0, ...over.filter((b) => b.lane < LANES).map((b) => b.lane + 1))
                  const shown = entries.slice(0, Math.max(1, IN_CELL - lanes))
                  const count = over.length + entries.length
                  const more = over.filter((b) => b.lane >= LANES).length + entries.length - shown.length
                  return (
                    <div key={d} role="gridcell" data-day={d} tabIndex={here ? 0 : -1} aria-current={d === today ? "date" : undefined} aria-label={`${longDay(d)}${count ? `, ${plural(count, "item")}` : ""}`} className={`cell${monthOf(d) === month ? "" : " other"}${d === today ? " today" : ""}`} onFocus={() => setDay(d)}>
                      <span className="number">{Number(d.slice(8))}</span>
                      {lanes ? <div className="lanes" style={{ height: lanes * LANE_PX }}>
                        {over.filter((b) => b.column === column && b.lane < LANES).map((b) => (
                          <div key={b.key} className="lane" style={{ top: b.lane * LANE_PX, width: `calc(${b.span * 100}% + ${(b.span - 1) * 13}px)` }}>{draw(b.entry, here ? undefined : -1, b)}</div>
                        ))}
                      </div> : null}
                      {shown.map((item) => entry(item, here ? undefined : -1))}
                      {more ? <button type="button" className="of-more" tabIndex={here ? 0 : -1} onClick={() => setOpened(d)}>+{more} more</button> : null}
                    </div>
                  )
                })}
              </div>
              )
            })}
          </div>
        )}
      </div>
      <Dialog open={Boolean(opened)} onClose={() => setOpened("")} title={opened ? longDay(opened) : ""} testID="day">
        <div className="of-cal-day">{(opened ? allOn(opened) : []).map(([item, stay]) => entry(item, undefined, stay))}</div>
      </Dialog>
    </div>
  )
}
