import { createContext, useContext, useId, type ReactNode } from "react"

type FieldInfo = { id: string; describedBy?: string; invalid: boolean }
const Context = createContext<FieldInfo | null>(null)

/** The id and error state of the surrounding field, for the control inside it. */
export function useFieldProps() {
  const field = useContext(Context)
  return field ? { id: field.id, "aria-describedby": field.describedBy, "aria-invalid": field.invalid || undefined } : {}
}

/** A control among others in one field, such as a cell of a table: it has an error of its own, or none. */
export function Part({ invalid, children }: { invalid: boolean; children: ReactNode }) {
  const id = useId()
  return <Context.Provider value={{ id, invalid }}>{children}</Context.Provider>
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  const id = useId()
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined
  return (
    <div className="of-field">
      <label htmlFor={id}>{label}</label>
      <Context.Provider value={{ id, describedBy, invalid: Boolean(error) }}>{children}</Context.Provider>
      {hint ? <span className="hint" id={`${id}-hint`}>{hint}</span> : null}
      {error ? <span className="error" id={`${id}-error`} role="alert">{error}</span> : null}
    </div>
  )
}

type Common = {
  value: string
  onChange: (value: string) => void
  label?: string
  placeholder?: string
  mono?: boolean
  disabled?: boolean
  readOnly?: boolean
}

/** On a phone, focus opens the keyboard over half the sheet: the person taps the field when they want it. */
const onPhone = (): boolean => window.matchMedia("(max-width: 599px)").matches

export function Input({ value, onChange, label, mono, onEnter, inputMode, autoFocus, secret, ...rest }: Common & { autoFocus?: boolean; /** Not readable over a shoulder. */ secret?: boolean; onEnter?: () => void; inputMode?: "text" | "decimal" | "numeric" }) {
  const field = useFieldProps()
  return (
    <input
      {...rest}
      {...field}
      autoFocus={autoFocus && !onPhone()}
      type={secret ? "password" : undefined}
      autoComplete={secret ? "current-password" : undefined}
      className={`of-input${mono ? " mono" : ""}`}
      aria-label={label}
      inputMode={inputMode}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onEnter ? (e) => { if (e.key === "Enter") onEnter() } : undefined}
    />
  )
}

export function TextArea({ value, onChange, label, mono, rows = 4, ...rest }: Common & { rows?: number; autoFocus?: boolean }) {
  const field = useFieldProps()
  return (
    <textarea
      {...rest}
      {...field}
      className={`of-input of-area${mono ? " mono" : ""}`}
      aria-label={label}
      rows={rows}
      value={value}
      spellCheck={mono ? false : undefined}
      autoCapitalize={mono ? "none" : undefined}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export function Switch({ checked, onChange, label, disabled }: { disabled?: boolean; checked: boolean; onChange: (value: boolean) => void; label: string }) {
  const field = useFieldProps()
  return (
    <label className="of-switch">
      <input {...field} type="checkbox" role="switch" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}
