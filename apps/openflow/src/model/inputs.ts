import type { InputSpec, Json } from "../../../../src/flow/types.ts"

/** Raw form state. A missing key means the person left the field alone. */
export type FormValues = Record<string, string | boolean>
export type Coerced = { inputs: Record<string, Json>; errors: Record<string, string> }

const show = (spec: InputSpec, value: Json): string => {
  if (spec.enum) return JSON.stringify(value)
  if (spec.type === "json") return JSON.stringify(value, null, 2)
  return String(value)
}

export function initialForm(specs: Record<string, InputSpec>): FormValues {
  const form: FormValues = {}
  for (const [name, spec] of Object.entries(specs)) {
    if (spec.default === undefined) continue
    form[name] = spec.type === "boolean" && !spec.enum ? Boolean(spec.default) : show(spec, spec.default)
  }
  return form
}

/** Choices for an enum input. The value is JSON text so the type survives a <select>. */
export function enumOptions(spec: InputSpec): { value: string; label: string }[] {
  const options = (spec.enum ?? []).map((item) => ({ value: JSON.stringify(item), label: typeof item === "string" ? item : JSON.stringify(item) }))
  if (spec.default === undefined) options.unshift({ value: "", label: spec.required ? "Choose one" : "Not set" })
  return options
}

export function coerceForm(specs: Record<string, InputSpec>, form: FormValues): Coerced {
  const inputs: Record<string, Json> = {}
  const errors: Record<string, string> = {}
  for (const [name, spec] of Object.entries(specs)) {
    const raw = form[name]
    const missing = raw === undefined || (typeof raw === "string" && raw.trim() === "")
    if (missing) {
      // A required boolean left off means false: a switch always shows a value.
      if (spec.type === "boolean" && !spec.enum) { if (spec.required) inputs[name] = false }
      else if (spec.required && spec.default === undefined) errors[name] = "Required"
      continue
    }
    if (spec.enum) {
      const found = spec.enum.find((item) => JSON.stringify(item) === raw)
      if (found === undefined) errors[name] = "Pick one of the choices"
      else inputs[name] = found
    } else if (spec.type === "boolean") inputs[name] = raw === true || raw === "true"
    else if (spec.type === "number") {
      const n = Number(raw)
      if (Number.isFinite(n)) inputs[name] = n
      else errors[name] = "Enter a number"
    } else if (spec.type === "json") {
      try { inputs[name] = JSON.parse(String(raw)) as Json } catch { errors[name] = "Not valid JSON" }
    } else inputs[name] = String(raw)
  }
  return { inputs, errors }
}
