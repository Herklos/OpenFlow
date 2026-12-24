// Filters over any list: a button that opens one choice per field, and the ones in use as words that go one at a time.
import { useId, useState } from "react"
import { Button } from "../ui/button"
import { Select } from "../ui/select"
import "../styles/records/filters.css"

export type FilterField = { name: string; title: string; choices: { value: string; label: string }[] }

export function FilterButton({ open, count, controls, onPress }: { open: boolean; count: number; controls: string; onPress: () => void }) {
  return <button type="button" className="of-btn default" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onPress}>{count ? `Filter (${count})` : "Filter"}</button>
}

export function useFilterPanel() {
  const id = useId()
  const [open, setOpen] = useState(false)
  return { id, open, toggle: () => setOpen(!open) }
}

export function FilterPanel({ id, open, fields, value, words, onChange }: {
  id: string
  open: boolean
  fields: FilterField[]
  value: Record<string, string>
  /** The filters in use, as said to the person. `name` is what is taken out of `value`. */
  words: { name: string; text: string; onRemove?: () => void }[]
  onChange: (value: Record<string, string>) => void
}) {
  const set = (name: string, next: string) => {
    const { [name]: _, ...rest } = value
    onChange(next ? { ...rest, [name]: next } : rest)
  }
  if (!open && !words.length) return null
  return (
    <div className="of-filters">
      {open ? (
        <div id={id} className="fields" role="group" aria-label="Filters">
          {fields.map((field) => (
            <label key={field.name}>
              <span>{field.title}</span>
              <Select label={field.title} value={value[field.name] ?? ""} onChange={(next) => set(field.name, next)} options={[{ value: "", label: "Any" }, ...field.choices, ...(value[field.name] && !field.choices.some((c) => c.value === value[field.name]) ? [{ value: value[field.name]!, label: value[field.name]!.replace(/^"|"$/g, "") }] : [])]} />
            </label>
          ))}
        </div>
      ) : null}
      {words.length ? (
        <ul className="used" aria-label="Filters in use">
          {words.map((word) => <li key={word.name}><span>{word.text}</span><Button kind="quiet" small label={`Remove the filter ${word.text}`} onPress={word.onRemove ?? (() => set(word.name, ""))}>Remove</Button></li>)}
        </ul>
      ) : null}
    </div>
  )
}
