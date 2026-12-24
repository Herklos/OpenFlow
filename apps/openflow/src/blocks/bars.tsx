// Bars: upright for periods, read one at a time; across for groups, where name and value are text so that the
// bars are also a table.
import { Link, type Href } from "expo-router"
import { useId, useState, type ReactNode } from "react"

export type Column = {
  id: string
  name: string
  /** What the bar says in full, after its name. */
  detail: string
  /** Stacked from the top down, each as a share of the tallest. */
  parts: { share: number; className: string }[]
  /** Set above the bar, for a chart of few periods. */
  label?: string
}

type UprightProps = { title: string; columns: Column[]; top?: string; legend?: ReactNode; first?: number }

/** Point at a bar, or use the arrow keys, to read it. It starts at `first`, else the last bar with something in it. */
export function UprightBars({ title, columns, top, legend, first }: UprightProps) {
  const id = useId()
  const [picked, setPicked] = useState<number | null>(null)
  const last = [...columns].reverse().findIndex((c) => c.parts.some((p) => p.share))
  const at = Math.min(picked ?? first ?? (last < 0 ? columns.length - 1 : columns.length - 1 - last), columns.length - 1)
  const column = columns[at]!
  const labelled = columns.some((c) => c.label !== undefined)
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    setPicked(Math.min(columns.length - 1, Math.max(0, at + (e.key === "ArrowLeft" ? -1 : 1))))
  }
  return (
    <section className="of-chart" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {legend}
      </header>
      <p className="readout" aria-live="polite">{column.name}: {column.detail}</p>
      <div className={labelled ? "plot labelled" : "plot"} tabIndex={0} role="group" aria-label={`${title}. Left and right arrows read each bar.`} onKeyDown={move} onPointerLeave={() => setPicked(null)}>
        {top === undefined ? null : <span className="top">{top}</span>}
        {columns.map((c, i) => (
          <span key={c.id} className={i === at ? "day picked" : "day"} onPointerEnter={() => setPicked(i)} onClick={() => setPicked(i)}>
            {c.label === undefined ? null : <small>{c.label}</small>}
            {c.parts.filter((p) => p.share).map((p) => <span key={p.className} className={p.className} style={{ height: `${p.share * 100}%` }} />)}
          </span>
        ))}
      </div>
      <div className="axis" aria-hidden="true"><span>{columns[0]!.name}</span><span>{columns.length > 1 ? columns[columns.length - 1]!.name : null}</span></div>
      <table className="of-hidden">
        <caption>{title}</caption>
        <tbody>{columns.filter((c) => c.parts.some((p) => p.share)).map((c) => <tr key={c.id}><th scope="row">{c.name}</th><td>{c.detail}</td></tr>)}</tbody>
      </table>
    </section>
  )
}

export type Row = { id: string; name: string; value: string; share: number; negative?: boolean; /** Where the name leads. */ href?: string }

export function AcrossBars({ title, names, values, rows }: { title: string; names: string; values: string; rows: Row[] }) {
  const id = useId()
  return (
    <section className="of-chart" aria-labelledby={id}>
      <header><h2 id={id}>{title}</h2></header>
      <table className="of-bars" aria-labelledby={id}>
        <thead className="of-hidden"><tr><th scope="col">{names}</th><th aria-hidden="true" /><th scope="col">{values}</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.href ? <Link href={row.href as Href} className="of-link">{row.name}</Link> : row.name}</th>
              <td className="bar" aria-hidden="true">{row.share ? <span className={row.negative ? "negative" : undefined} style={{ width: `${row.share * 100}%` }} /> : null}</td>
              <td className="num">{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
