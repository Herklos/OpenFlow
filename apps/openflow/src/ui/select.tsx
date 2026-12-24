import { useFieldProps } from "./field"

export type SelectOption = { value: string; label: string }

export function Select({ value, options, onChange, label, disabled }: {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  label?: string
  disabled?: boolean
}) {
  const field = useFieldProps()
  return (
    <span className="of-select">
      <select {...field} className="of-input" aria-label={label} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
    </span>
  )
}
