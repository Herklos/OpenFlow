import { useState } from "react"
import { Link } from "expo-router"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { duration, plural } from "../model/format.ts"
import { Empty } from "../ui/banner"
import { StatusMark } from "../ui/status"
import { dayName, dayText, flowHref, money, percent, type Day } from "./model/screens.ts"

type Metrics = Extract<ScreenPayload, { type: "metrics" }>

/** Runs per day as plain bars. Point at a day, or use the arrow keys, to read it. */
function Days({ days }: { days: Day[] }) {
  const [picked, setPicked] = useState<number | null>(null)
  const most = Math.max(1, ...days.map((d) => d.total))
  const last = [...days].reverse().findIndex((d) => d.total)
  const at = picked ?? (last < 0 ? days.length - 1 : days.length - 1 - last)
  const day = days[Math.min(at, days.length - 1)]!
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    setPicked(Math.min(days.length - 1, Math.max(0, at + (e.key === "ArrowLeft" ? -1 : 1))))
  }
  return (
    <section className="of-chart" aria-labelledby="h-days">
      <header>
        <h2 id="h-days">Runs per day</h2>
        <ul className="legend">
          <li><StatusMark status="succeeded" />Succeeded</li>
          <li><StatusMark status="failed" />Failed</li>
          <li><StatusMark status="pending" />Other</li>
        </ul>
      </header>
      <p className="readout" aria-live="polite">{dayName(day.day)}: {dayText(day)}</p>
      <div className="plot" tabIndex={0} role="group" aria-label="Runs per day. Left and right arrows read each day." onKeyDown={move} onPointerLeave={() => setPicked(null)}>
        <span className="top">{most}</span>
        {days.map((d, i) => (
          <span key={d.day} className={i === at ? "day picked" : "day"} onPointerEnter={() => setPicked(i)} onClick={() => setPicked(i)}>
            {d.total - d.succeeded - d.failed > 0 ? <span className="other" style={{ height: `${((d.total - d.succeeded - d.failed) / most) * 100}%` }} /> : null}
            {d.failed ? <span className="failed" style={{ height: `${(d.failed / most) * 100}%` }} /> : null}
            {d.succeeded ? <span className="succeeded" style={{ height: `${(d.succeeded / most) * 100}%` }} /> : null}
          </span>
        ))}
      </div>
      <div className="axis" aria-hidden="true"><span>{dayName(days[0]!.day)}</span><span>{dayName(days[days.length - 1]!.day)}</span></div>
      <table className="of-hidden">
        <caption>Runs per day</caption>
        <tbody>{days.filter((d) => d.total).map((d) => <tr key={d.day}><th scope="row">{dayName(d.day)}</th><td>{dayText(d)}</td></tr>)}</tbody>
      </table>
    </section>
  )
}

export function MetricsView({ screen }: { screen: Metrics }) {
  if (!screen.total) return <div className="of-view-scroll"><div className="of-column"><Empty title={`No runs in the last ${screen.days} days`} /></div></div>
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const figures: [string, string, string][] = [
    ["Runs", String(screen.total), `in ${plural(screen.days, "day")}`],
    ["Success rate", percent(screen.success_rate), `${screen.succeeded} succeeded, ${screen.failed} failed`],
    ["Median duration", screen.median_duration_ms === null ? "None yet" : duration(screen.median_duration_ms), "of runs that ended"],
    ["Cost", money(screen.cost_usd), "of all runs"],
  ]
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        <dl className="of-figures">
          {figures.map(([name, value, about]) => <div key={name}><dt>{name}</dt><dd><b>{value}</b><span>{about}</span></dd></div>)}
        </dl>
        <Days days={screen.per_day} />
        <div className="of-table" tabIndex={0} role="group" aria-label="Figures by flow">
          <table>
            <thead><tr><th scope="col">Flow</th><th scope="col">Runs</th><th scope="col">Success rate</th><th scope="col">Median duration</th><th scope="col">Cost</th></tr></thead>
            <tbody>
              {screen.by_flow.map((row) => (
                <tr key={row.flow}>
                  <th scope="row"><Link href={flowHref(row.flow)} className="of-link">{titles[row.flow] ?? row.flow}</Link></th>
                  <td className="num">{row.total}</td>
                  <td className="num">{percent(row.success_rate)}</td>
                  <td className="num">{row.median_duration_ms === null ? "None yet" : duration(row.median_duration_ms)}</td>
                  <td className="num">{money(row.cost_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
