// Controls the newer steps share.
import { useState } from "react"
import { stringify } from "yaml"
import { Input, Select, TextArea, type SelectOption } from "../../../ui"
import type { Plain } from "../../model/doc.ts"
import type { Path } from "../../model/fields.ts"
import { bodyValue, codes, typed, unapproved, writes } from "../../model/steps.ts"
import { asText, ChoiceSetting, Setting, TextSetting, type Bound } from "../controls"

/** A choice when the names are known, plain text when they are not (or a template stands there). */
export function Pick({ bound, path, label, hint, names, none }: { bound: Bound; path: Path; label: string; hint?: string; names: SelectOption[]; none: string }) {
  const value = asText(bound.get(path))
  if (!names.length || value.includes("{{")) return <TextSetting bound={bound} path={path} label={label} hint={hint} mono />
  return <ChoiceSetting bound={bound} path={path} label={label} hint={hint} options={[{ value: "", label: none }, ...names]} />
}

/** One argument or record field, kept as the type it asks for. */
export function TypedSetting({ bound, path, label, type, hint, values }: { bound: Bound; path: Path; label: string; type?: string; hint?: string; values?: string[] }) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = bound.get(path)
  const shown = asText(value)
  const write = (text: string) => bound.set(path, typed(text, type))
  const choices = type === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : values?.map((v) => ({ value: v, label: v }))
  const pick = choices && (value === undefined || choices.some((c) => c.value === shown))
  return (
    <Setting label={label} hint={hint} problems={bound.problems(path.join("."))} onBlur={() => { setDraft(null); bound.editor.seal() }}>
      {pick
        ? <Select value={shown} options={[{ value: "", label: "Not set" }, ...choices]} onChange={write} />
        : <Input value={draft ?? shown} onChange={(text) => { setDraft(text); write(text) }} />}
    </Setting>
  )
}

/** Fields written as YAML or JSON, or plain text. Read when the field is left, so half-typed text is not reshaped. */
export function BodySetting({ bound, path, label, hint }: { bound: Bound; path: Path; label: string; hint: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = bound.get(path)
  const written = value === undefined || value === null ? "" : typeof value === "string" ? value : stringify(value).replace(/\n$/, "")
  const commit = () => {
    if (draft === null) return
    bound.set(path, bodyValue(draft) as Plain | undefined, `Edit ${label.toLowerCase()}`)
    setDraft(null)
    bound.editor.seal()
  }
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={commit}>
      <TextArea mono rows={5} value={draft ?? written} onChange={setDraft} />
    </Setting>
  )
}

export function CodesSetting({ bound, path, label, hint }: { bound: Bound; path: Path; label: string; hint: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = bound.get(path)
  const shown = Array.isArray(value) ? value.join(", ") : asText(value)
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={() => { setDraft(null); bound.editor.seal() }}>
      <Input mono value={draft ?? shown} onChange={(text) => { setDraft(text); bound.set(path, codes(text)) }} />
    </Setting>
  )
}

/** Said plainly when a step changes something outside and nobody has to agree first. */
export function Unapproved({ bound, effect }: { bound: Bound; effect?: string }) {
  const def = bound.editor.model!.def
  const id = bound.target.kind === "node" ? bound.target.id : ""
  if (!writes(bound.raw, effect) || !unapproved(def, id)) return null
  return <p className="of-ed-note">This step changes data outside, and nobody approves it first. Add an “Ask a person” step before it.</p>
}
