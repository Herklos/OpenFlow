import { Link } from "expo-router"
import { useId } from "react"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { UprightBars } from "../blocks/bars"
import { Figures } from "../blocks/figures"
import { duration, plural } from "../model/format.ts"
import { Empty } from "../ui/banner"
import { StatusMark } from "../ui/status"
import { dayName, dayText, flowHref, money, pairText, percent, type Day } from "./model/screens.ts"

type Metrics = Extract<ScreenPayload, { type: "metrics" }>

const LEGEND = (
  <ul className="legend">
    <li><StatusMark status="succeeded" />Succeeded</li>
    <li><StatusMark status="failed" />Failed</li>
    <li><StatusMark status="pending" />Other</li>
  </ul>
)

function Days({ days }: { days: Day[] }) {
  const most = Math.max(1, ...days.map((d) => d.total))
  const columns = days.map((d) => ({
    id: d.day, name: dayName(d.day), detail: dayText(d),
    parts: [
      { share: (d.total - d.succeeded - d.failed) / most, className: "other" },
      { share: d.failed / most, className: "failed" },
      { share: d.succeeded / most, className: "succeeded" },
    ],
  }))
  return <UprightBars title="Runs per day" columns={columns} top={String(most)} legend={LEGEND} />
}

/** Each figure against the days before, with the one that guards it: all runs first, then each flow when there are several. */
function Against({ screen, title }: { screen: Metrics; title: (flow: string) => string }) {
  const id = useId()
  const flows = screen.by_flow.length > 1 ? screen.by_flow : []
  const rows = [{ flow: "", pairs: screen.pairs }, ...flows].flatMap(({ flow, pairs }) => (pairs ?? []).map((pair) => ({ flow, pair: pairText(pair) })))
  if (!rows.length) return null
  return (
    <section className="of-chart" aria-labelledby={id}>
      <header><h2 id={id}>Against the {plural(screen.days, "day")} before</h2></header>
      <div className="of-table" tabIndex={0} role="group" aria-labelledby={id}>
        <table>
          <thead><tr><th scope="col">Flow</th><th scope="col">Figure</th><th scope="col">Verdict</th><th scope="col">Value</th><th scope="col">Held by</th></tr></thead>
          <tbody>
            {rows.map(({ flow, pair }) => (
              <tr key={`${flow} ${pair.name}`}>
                <th scope="row">{flow ? <Link href={flowHref(flow)} className="of-link">{title(flow)}</Link> : "All runs"}</th>
                <td>{pair.name}</td>
                <td>{pair.verdict}</td>
                <td>{pair.value}</td>
                <td>{pair.guard}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function MetricsView({ screen }: { screen: Metrics }) {
  if (!screen.total) return <div className="of-view-scroll"><div className="of-column"><Empty title={`No runs in the last ${screen.days} days`} /></div></div>
  const titles = Object.fromEntries(screen.flows.map((f) => [f.name, f.title ?? f.name]))
  const figures = [
    { name: "Runs", value: String(screen.total), about: `in ${plural(screen.days, "day")}` },
    { name: "Success rate", value: percent(screen.success_rate), about: `${screen.succeeded} succeeded, ${screen.failed} failed` },
    { name: "Median duration", value: screen.median_duration_ms === null ? "None yet" : duration(screen.median_duration_ms), about: "of runs that ended" },
    { name: "Cost", value: money(screen.cost_usd), about: "of all runs" },
  ]
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        <Figures items={figures} />
        <Against screen={screen} title={(flow) => titles[flow] ?? flow} />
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
