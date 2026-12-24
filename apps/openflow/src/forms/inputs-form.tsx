import type { InputSpec } from "../../../../src/flow/types.ts"
import { enumOptions, type FormValues } from "../model/inputs.ts"
import { Field, Input, Switch, TextArea } from "../ui/field"
import { Select } from "../ui/select"
import { Stack } from "../ui/row"

export function InputsForm({ specs, values, errors, onChange, autoFocus }: {
  autoFocus?: boolean
  specs: Record<string, InputSpec>
  values: FormValues
  errors: Record<string, string>
  onChange: (values: FormValues) => void
}) {
  const set = (name: string, value: string | boolean) => onChange({ ...values, [name]: value })
  if (!Object.keys(specs).length) return null
  return (
    <Stack gap={12}>
      {Object.entries(specs).map(([name, spec], i) => {
        const label = spec.required ? `${name} (required)` : name
        const value = values[name]
        const text = typeof value === "string" ? value : ""
        return (
          <Field key={name} label={label} hint={spec.description} error={errors[name]}>
            {spec.enum ? (
              <Select value={text} options={enumOptions(spec)} onChange={(v) => set(name, v)} label={name} />
            ) : spec.type === "boolean" ? (
              <Switch checked={value === true} onChange={(v) => set(name, v)} label={value === true ? "Yes" : "No"} />
            ) : spec.type === "json" ? (
              <TextArea value={text} onChange={(v) => set(name, v)} label={name} placeholder='{"key": "value"}' mono />
            ) : (
              <Input autoFocus={autoFocus && i === 0} value={text} onChange={(v) => set(name, v)} label={name} inputMode={spec.type === "number" ? "decimal" : "text"} />
            )}
          </Field>
        )
      })}
    </Stack>
  )
}
