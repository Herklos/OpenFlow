import { useEffect, useRef, type ReactNode } from "react"
import type { InputSpec, Json } from "../../../../src/flow/types.ts"
import { plainName } from "../data/format.ts"
import { coerceForm, enumOptions, isList, limitText, listEntries, parseDuration, type FormValues } from "../model/inputs.ts"
import { isTable } from "./rows.ts"
import { Field, Switch } from "../ui/field"
import { Select } from "../ui/select"
import { Stack } from "../ui/row"
import { LikeOffer } from "../records/like-offer"
import { offers, whoIs } from "../records/model/like.ts"
import { RecordPicker } from "../records/record-picker"
import { CheckList, Choices, EntryList, GrowingText, TypedInput } from "./controls"
import { TableInput } from "./table-input"
import "../styles/data.css"

type Control = { spec: InputSpec; label: string; raw: string | boolean | undefined; set: (value: string | boolean) => void; autoFocus?: boolean; /** The values beside it, for a list of records that depends on them. */ beside: () => Record<string, Json> }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/

/** Only `format` decides the control: a name or a description never does. */
function control({ spec, label, raw, set, autoFocus, beside }: Control): ReactNode {
  const text = typeof raw === "string" ? raw : ""
  const shared = { value: text, onChange: set, label, autoFocus }
  const { kind, when } = spec as InputSpec & { kind?: string; when?: string }
  if (kind) return <RecordPicker kind={kind} where={when} inputs={when?.includes("inputs.") ? JSON.stringify(beside()) : undefined} label={label} value={text} onChange={set} />
  if (spec.enum) {
    const options = enumOptions(spec)
    const short = spec.enum.length <= 4 && options.every((o) => o.label.length <= 16)
    return short
      ? <Choices value={text} options={options.filter((o) => o.value !== "" || !spec.required)} onChange={set} label={label} />
      : <Select value={text} options={options} onChange={set} label={label} />
  }
  if (isTable(spec)) return <TableInput spec={spec} raw={raw} label={label} onChange={set} />
  if (spec.type === "boolean") return <Switch checked={raw === true} onChange={set} label={spec.description ?? (raw === true ? "Yes" : "No")} />
  if (isList(spec)) {
    const list = listEntries(raw)
    const change = (next: string[]) => set(JSON.stringify(next))
    return spec.items ? <CheckList items={spec.items} chosen={list} onChange={change} label={label} /> : <EntryList entries={list} onChange={change} label={label} />
  }
  if (spec.type === "json") return <GrowingText {...shared} mono />
  if (spec.type === "number") {
    if (spec.format === "duration") {
      const seconds = parseDuration(text)
      return (
        <>
          <TypedInput {...shared} />
          <span className="hint">{seconds === undefined ? "Such as 1h 30m. A number alone is seconds." : `${seconds} seconds`}</span>
        </>
      )
    }
    const limits = limitText(spec)
    return (
      <>
        <TypedInput {...shared} inputMode="decimal" unit={spec.format === "percent" ? "%" : spec.unit} />
        {limits ? <span className="hint">{limits}</span> : null}
      </>
    )
  }
  const format = spec.format
  if (format === "multiline" || format === "markdown" || format === "code" || format === "diff") return <GrowingText {...shared} mono={format === "code" || format === "diff"} />
  // A date field cannot show text in another shape, so such a default stays editable as text.
  if (format === "date") return <TypedInput {...shared} type={!text || DATE.test(text) ? "date" : "text"} />
  if (format === "datetime") return <TypedInput {...shared} type={!text || MOMENT.test(text) ? "datetime-local" : "text"} />
  return <TypedInput {...shared} type={format === "url" || format === "email" ? format : "text"} unit={spec.unit} />
}

/**
 * The one form. A label is the `title`, else the name in plain words. Optional fields are the ones marked.
 * `errors` arrive on submit, and focus moves to the first field that has one.
 */
export function InputsForm({ specs, values, errors, onChange, autoFocus, inputs, doubt = [] }: {
  /** Fields a machine read and was not sure of. */
  doubt?: string[]
  autoFocus?: boolean
  /** What `inputs` means here, when it is not the fields of this form: the inputs of the run a question belongs to. */
  inputs?: Record<string, Json>
  specs: Record<string, InputSpec>
  values: FormValues
  errors: Record<string, string>
  onChange: (values: FormValues) => void
}) {
  const form = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const at = Object.keys(specs).findIndex((name) => errors[name])
    if (at < 0) return
    const field = form.current?.querySelectorAll("[data-field]")[at]
    // In a table, the cell that is wrong.
    const cell = field?.querySelector<HTMLElement>("[data-wrong] :is(input, select)")
    ;(cell ?? field?.querySelector<HTMLElement>('input, textarea, select, [role="radio"][tabindex="0"], button'))?.focus()
  }, [errors])
  if (!Object.keys(specs).length) return null
  const who = whoIs(specs, values)
  return (
    <div ref={form}>
      <Stack gap={12}>
        {Object.entries(specs).map(([name, spec], i) => {
          const title = spec.title ?? plainName(name)
          const flag = spec.type === "boolean" && !spec.enum
          const set = (value: string | boolean) => onChange({ ...values, [name]: value })
          return (
            <div key={name} data-field={name} className={doubt.includes(name) ? "of-doubt" : undefined}>
              <Field label={spec.required || flag ? title : `${title} (optional)`} hint={[doubt.includes(name) ? "Not sure this was read right. Check it." : "", flag ? "" : spec.description].filter(Boolean).join(" ") || undefined} error={errors[name]}>
                {control({ spec, label: title, raw: values[name], set, autoFocus: autoFocus && i === 0, beside: () => inputs ?? coerceForm(specs, values).inputs })}
                {offers(spec) && !values[name] ? <LikeOffer kind={spec.kind} who={who} onPick={set} /> : null}
              </Field>
            </div>
          )
        })}
      </Stack>
    </div>
  )
}
