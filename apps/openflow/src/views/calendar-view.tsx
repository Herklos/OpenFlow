// Runs on the day they belong to and, outlined, what a schedule will start.
import { Link, useRouter } from "expo-router"
import type { DashboardBlock } from "../../../../src/flow/types.ts"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { Month } from "../blocks/month"
import { plural } from "../model/format.ts"
import { statusLook } from "../model/status.ts"
import { StatusMark } from "../ui/status"
import { byDay, type DayEntry } from "./model/calendar.ts"
import { flowHref, runHref } from "./model/screens.ts"

type Calendar = Extract<ScreenPayload, { type: "calendar" }>
type Titles = Record<string, string>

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
  const titles: Titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const note = screen.undated ? <p className="of-note">{plural(screen.undated, "run has", "runs have")} no date and {screen.undated === 1 ? "is" : "are"} not shown.</p> : null
  return <Month month={wanted ?? screen.month} days={byDay(screen.items, screen.planned)} draw={(entry, tab) => <Row entry={entry} titles={titles} tab={tab} />} onMonth={(month) => router.setParams({ month })} note={note} embedded={embedded} />
}
