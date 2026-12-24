import { View } from "react-native"
import { Field } from "../../../openboard/src/components/ui/form/field"
import { Input, Textarea } from "../../../openboard/src/components/ui/form/input"
import { Select } from "../../../openboard/src/components/ui/form/select"
import { Switch } from "../../../openboard/src/components/ui/form/switch"
import { useTheme } from "../../../openboard/src/theme"
import type { InputSpec } from "../../../../src/flow/types.ts"
import { enumOptions, type FormValues } from "../model/inputs.ts"

export function InputsForm({ specs, values, errors, onChange }: {
  specs: Record<string, InputSpec>
  values: FormValues
  errors: Record<string, string>
  onChange: (values: FormValues) => void
}) {
  const { theme } = useTheme()
  const set = (name: string, value: string | boolean) => onChange({ ...values, [name]: value })
  return (
    <View style={{ gap: theme.space[3] }}>
      {Object.entries(specs).map(([name, spec]) => {
        const label = spec.required ? `${name} (required)` : name
        const value = values[name]
        const text = typeof value === "string" ? value : ""
        return (
          <Field key={name} label={label} hint={spec.description} error={errors[name]}>
            {spec.enum ? (
              <Select value={text} options={enumOptions(spec)} onChange={(v) => set(name, v)} accessibilityLabel={name} />
            ) : spec.type === "boolean" ? (
              <Switch checked={value === true} onChange={(v) => set(name, v)} label={value === true ? "Yes" : "No"} accessibilityLabel={name} />
            ) : spec.type === "json" ? (
              <Textarea value={text} onChangeText={(v) => set(name, v)} accessibilityLabel={name} placeholder='{"key": "value"}' style={{ fontFamily: theme.fonts.mono }} />
            ) : (
              <Input value={text} onChangeText={(v) => set(name, v)} accessibilityLabel={name} inputMode={spec.type === "number" ? "decimal" : "text"} />
            )}
          </Field>
        )
      })}
    </View>
  )
}
