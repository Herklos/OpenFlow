// The controls of the one form that `ui/` does not have: typed inputs, a unit beside a number, growing text,
// a short row of choices and lists.
import { useEffect, useRef } from "react"
import { Button } from "../ui/button"
import { useFieldProps } from "../ui/field"
import { Segmented } from "../ui/segmented"

type Value = { value: string; onChange: (value: string) => void; label: string; autoFocus?: boolean }

const onPhone = (): boolean => window.matchMedia("(max-width: 599px)").matches

export function TypedInput({ value, onChange, label, autoFocus, type = "text", inputMode, unit }: Value & { type?: string; inputMode?: "decimal"; unit?: string }) {
  const field = useFieldProps()
  const input = (
    <input
      {...field}
      className="of-input"
      type={type}
      inputMode={inputMode}
      aria-label={unit ? `${label}, in ${unit}` : label}
      autoFocus={autoFocus && !onPhone()}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
  return unit ? <span className="of-unit">{input}<span aria-hidden="true">{unit}</span></span> : input
}

export function GrowingText({ value, onChange, label, autoFocus, mono }: Value & { mono?: boolean }) {
  const field = useFieldProps()
  return (
    <textarea
      {...field}
      className={`of-input of-grow${mono ? " mono" : ""}`}
      rows={Math.min(14, Math.max(3, value.split("\n").length))}
      aria-label={label}
      autoFocus={autoFocus && !onPhone()}
      spellCheck={mono ? false : undefined}
      autoCapitalize={mono ? "none" : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/** A few short choices side by side. */
export function Choices({ value, options, onChange, label }: { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  // With nothing chosen yet the group still has to be reachable by Tab.
  useEffect(() => {
    const first = box.current?.querySelector<HTMLButtonElement>('[role="radio"]')
    if (first && !options.some((o) => o.value === value)) first.tabIndex = 0
  })
  return <div ref={box} className="of-choices"><Segmented value={value} options={options} onChange={onChange} label={label} /></div>
}

export function CheckList({ items, chosen, onChange, label }: { items: string[]; chosen: string[]; onChange: (chosen: string[]) => void; label: string }) {
  // The order is the order offered; an entry that is no longer offered is kept.
  const toggle = (item: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(item)
    else next.delete(item)
    onChange([...items.filter((i) => next.has(i)), ...chosen.filter((i) => !items.includes(i) && next.has(i))])
  }
  return (
    <div className="of-checks" role="group" aria-label={label}>
      {[...new Set([...items, ...chosen])].map((item) => (
        <label key={item}>
          <input type="checkbox" checked={chosen.includes(item)} onChange={(e) => toggle(item, e.target.checked)} />
          <span>{item}</span>
        </label>
      ))}
    </div>
  )
}

export function EntryList({ entries, onChange, label }: { entries: string[]; onChange: (entries: string[]) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const focus = useRef<number | null>(null)
  useEffect(() => {
    if (focus.current === null) return
    const inputs = box.current?.querySelectorAll<HTMLElement>("input")
    const at = inputs?.[Math.min(focus.current, (inputs?.length ?? 0) - 1)]
    ;(at ?? box.current?.querySelector<HTMLElement>("button"))?.focus()
    focus.current = null
  })
  const add = (at: number) => {
    focus.current = at
    onChange([...entries.slice(0, at), "", ...entries.slice(at)])
  }
  return (
    <div ref={box} className="of-entries" role="group" aria-label={label}>
      {entries.map((entry, i) => (
        <div key={i}>
          <input
            className="of-input"
            aria-label={`${label}, entry ${i + 1}`}
            value={entry}
            onChange={(e) => onChange(entries.map((old, at) => (at === i ? e.target.value : old)))}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return
              e.preventDefault()
              add(i + 1)
            }}
          />
          <Button kind="quiet" small label={`Remove entry ${i + 1} of ${label}`} onPress={() => { focus.current = i; onChange(entries.filter((_, at) => at !== i)) }}>Remove</Button>
        </div>
      ))}
      <Button small label={`Add an entry to ${label}`} onPress={() => add(entries.length)}>Add entry</Button>
    </div>
  )
}
