// The flows of a domain: a searchable list of checkboxes. The chosen ones come first, in their order.
import { useState } from "react"
import { Input } from "../ui/field"
import { Order } from "../edit/file/fields"

export type Choice = { name: string; title?: string }

export function FlowPicker({ flows, chosen, onChange }: { flows: Choice[]; chosen: string[]; onChange: (next: string[]) => void }) {
  const [search, setSearch] = useState("")
  const word = search.trim().toLowerCase()
  const titles = new Map(flows.map((f) => [f.name, f.title]))
  const rest = flows.filter((f) => !chosen.includes(f.name)).sort((a, b) => (a.title ?? a.name).localeCompare(b.title ?? b.name))
  const shown = [...chosen, ...rest.map((f) => f.name)].filter((name) => `${name} ${titles.get(name) ?? ""}`.toLowerCase().includes(word))
  const swap = (from: number, to: number) => {
    const next = [...chosen]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  return (
    <div className="of-flow-picker">
      <Input value={search} onChange={setSearch} label="Search flows" placeholder="Search flows" />
      <ul>
        {shown.map((name) => {
          const at = chosen.indexOf(name)
          const title = titles.get(name) ?? name
          return (
            <li key={name}>
              <label>
                <input type="checkbox" checked={at >= 0} onChange={(e) => onChange(e.target.checked ? [...chosen, name] : chosen.filter((c) => c !== name))} />
                <span>{title}{title === name ? null : <small>{name}</small>}{flows.length && !titles.has(name) ? <small>not found</small> : null}</span>
              </label>
              {at >= 0 && !word ? <Order name={title} index={at} count={chosen.length} onMove={(to) => swap(at, to)} /> : null}
            </li>
          )
        })}
      </ul>
      {shown.length ? null : <p className="of-ed-hint">{flows.length ? "No flow matches." : "There are no flows yet."}</p>}
    </div>
  )
}
