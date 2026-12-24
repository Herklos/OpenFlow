// Two to five values side by side, a row per field. It knows nothing of models or runs: a side has a name and what is
// said under it. On a phone the sides of a field stand under each other.
import { useId, useState, type CSSProperties, type ReactNode } from "react"
import type { Json, OutputSchema } from "../../../../src/flow/types.ts"
import { compareRows } from "../data/compare.ts"
import { Value } from "../data/value"
import { plural } from "../model/format.ts"
import { Switch } from "../ui/field"
import "../styles/compare.css"

export type Side = { id: string; name: string; value?: Json; /** Under the name: a model, a price, why it was picked. */ about?: ReactNode; /** Instead of values, when there is none. */ error?: string; marked?: boolean }

export function Compare({ label, sides, schema, foot }: { label: string; sides: Side[]; schema?: OutputSchema; /** Under each side: a button to pick it. */ foot?: (side: Side) => ReactNode }) {
  const id = useId()
  const [all, setAll] = useState(true)
  const shown = sides.filter((side) => side.error === undefined)
  const rows = compareRows(shown.map((side) => side.value), schema)
  const same = rows.filter((row) => row.same).length
  const mixed = shown.length > 1 && same > 0 && same < rows.length
  const missing = sides.filter((side) => side.error !== undefined)
  return (
    <div className="of-compare">
      {mixed ? <div className="tools"><Switch checked={!all} onChange={(only) => setAll(!only)} label="Only what differs" /><span className="of-note">{plural(same, "field")} the same</span></div>
        : shown.length > 1 && same === rows.length ? <p className="of-note">They are all the same.</p> : null}
      {shown.length ? (
        <div className="frame" role="region" aria-label={label} tabIndex={0}>
          <table aria-label={label} style={{ "--sides": shown.length } as CSSProperties}>
            <thead>
              <tr><td />{shown.map((side) => <th key={side.id} id={`${id}-${side.id}`} scope="col" className={side.marked ? "marked" : undefined}><span className="name">{side.name}</span>{side.about ? <span className="about">{side.about}</span> : null}</th>)}</tr>
            </thead>
            <tbody>
              {rows.filter((row) => all || !mixed || !row.same).map((row) => (
                <tr key={row.name} className={row.same && shown.length > 1 ? "same" : undefined}>
                  <th scope="row">{row.title}</th>
                  {row.values.map((value, i) => (
                    <td key={shown[i]!.id} className={shown[i]!.marked ? "marked" : undefined}>
                      <span className="who" aria-hidden="true">{shown[i]!.name}</span>
                      {value === undefined ? <span className="of-none">None</span> : <Value value={value} look={row.look} schema={row.schema} label={`${row.title}, ${shown[i]!.name}`} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {foot ? <tfoot><tr><td />{shown.map((side) => <td key={side.id} className={side.marked ? "marked" : undefined}>{foot(side)}</td>)}</tr></tfoot> : null}
          </table>
        </div>
      ) : null}
      {missing.length ? <ul className="missing">{missing.map((side) => <li key={side.id}><b>{side.name}</b> has no answer. {side.error}</li>)}</ul> : null}
    </div>
  )
}
