// A time zone by name, with the browser's own list to search in.
import { useId } from "react"
import { useNow } from "../api/use-now.ts"
import { clockIn, zoneNames } from "../data/zones.ts"
import { useFieldProps } from "../ui/field"

const NAMES = zoneNames()

export function ZoneInput({ value, placeholder, onChange }: { value: string; placeholder?: string; onChange: (zone: string) => void }) {
  const list = useId()
  return (
    <>
      <input {...useFieldProps()} className="of-input" list={list} autoComplete="off" spellCheck={false} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={list}>{NAMES.map((name) => <option key={name} value={name} />)}</datalist>
    </>
  )
}

/** What the clock shows there, as the hint of the field. */
export function useClock(zone: string): string {
  const now = useNow()
  const clock = clockIn(zone, new Date(now))
  return clock ? `It is ${clock} there.` : ""
}
