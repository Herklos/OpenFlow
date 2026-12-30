// Form controls bound to one field of the file.
import { useRef, useState, type ReactNode } from "react"
import { Field, Input, Select, Switch, TextArea, type SelectOption } from "../../ui"
import { isRaw, type Plain, type Raw } from "../model/doc.ts"
import type { Path, Target } from "../model/fields.ts"
import { setField } from "../model/fields.ts"
import { splitList } from "../model/text.ts"
import { at } from "../model/problems.ts"
import type { Ref } from "../model/available.ts"
import { FUNCTIONS } from "../model/steps.ts"
import type { Problem } from "../../../../../src/flow/types.ts"
import type { Editor } from "../state/use-editor.ts"

export type Bound = {
  editor: Editor
  target: Target
  /** The step or flow as written, `defaults` filled in. */
  raw: Raw
  get: (path: Path) => Plain | undefined
  set: (path: Path, value: Plain | undefined, label?: string) => void
  problems: (path: string) => Problem[]
}

export function bind(editor: Editor, target: Target, raw: Raw): Bound {
  const id = target.kind === "node" ? target.id : undefined
  const list = id === undefined ? editor.problems.flow : editor.problems.marks[id]
  return {
    editor, target, raw,
    get: (path) => path.reduce<Plain | undefined>((value, key) => (Array.isArray(value) ? value[Number(key)] : isRaw(value) ? value[key] : undefined), raw),
    set: (path, value, label) => {
      const where = `${id ?? ""}:${path.join(".")}`
      editor.apply((text) => setField(text, target, path, value), label ?? `Edit ${path.filter((k) => typeof k === "string").join(" ")}`, where)
    },
    problems: (path) => at(list, id, path),
  }
}

export const asText = (value: Plain | undefined): string => (value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value))

/** A field with its YAML key as quiet secondary help, and the problems that belong to it. */
export function Setting({ label, name, hint, problems, children, onBlur }: { label: string; name?: string; hint?: string; problems?: Problem[]; children: ReactNode; onBlur?: () => void }) {
  return (
    <div className="of-ed-setting" onBlur={onBlur}>
      {name ? <code className="of-ed-key" aria-hidden="true">{name}</code> : null}
      <Field label={label} hint={hint} error={problems?.length ? problems.map((p) => p.message).join(". ") : undefined}>{children}</Field>
    </div>
  )
}

type Common = { bound: Bound; path: Path; label: string; hint?: string; placeholder?: string; mono?: boolean }

export function TextSetting({ bound, path, label, hint, placeholder, mono }: Common) {
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={bound.editor.seal}>
      <Input value={asText(bound.get(path))} onChange={(v) => bound.set(path, v)} placeholder={placeholder} mono={mono} />
    </Setting>
  )
}

export function NumberSetting({ bound, path, label, hint, placeholder, write }: Common & { write?: Path }) {
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={bound.editor.seal}>
      <Input inputMode="numeric" value={asText(bound.get(write ?? path))} onChange={(v) => { if (/^\d*$/.test(v)) bound.set(write ?? path, v === "" ? undefined : Number(v)) }} placeholder={placeholder} />
    </Setting>
  )
}

/** Inserts `text` where the cursor was in the control inside `box`. */
function insertion(box: HTMLElement | null, value: string, text: string): { next: string; caret: number } {
  const field = box?.querySelector<HTMLTextAreaElement>("textarea, input")
  const start = field?.selectionStart ?? value.length
  const end = field?.selectionEnd ?? value.length
  requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(start + text.length, start + text.length) })
  return { next: value.slice(0, start) + text + value.slice(end), caret: start + text.length }
}

const functions = FUNCTIONS.map((call) => ({ value: call, label: `Function: ${call}` }))

export function RefPicker({ refs, onPick, from = "an input or a step" }: { refs: Ref[]; onPick: (ref: string) => void; from?: string }) {
  if (!refs.length) return null
  return (
    <div className="of-ed-refs">
      <Select label="Insert a reference at the cursor" value="" onChange={(v) => { if (v) onPick(v) }} options={[{ value: "", label: `Insert a value from ${from}` }, ...refs.map((r) => ({ value: r.value, label: r.value })), ...functions]} />
    </div>
  )
}

/** A tall text field. A block string keeps its final newline, which is not shown. */
export function LongSetting({ bound, path, label, hint, placeholder, mono, rows = 8, refs, bare }: Common & { rows?: number; refs?: Ref[]; bare?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const written = asText(bound.get(path))
  const shown = written.replace(/\n$/, "")
  const write = (v: string) => bound.set(path, v && (written.endsWith("\n") || v.includes("\n")) ? `${v}\n` : v)
  return (
    <div ref={box}>
      <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={bound.editor.seal}>
        <TextArea value={shown} onChange={write} rows={rows} mono={mono} placeholder={placeholder} />
      </Setting>
      {refs ? <RefPicker refs={refs} onPick={(ref) => write(insertion(box.current, shown, bare ? ref : `{{ ${ref} }}`).next)} /> : null}
    </div>
  )
}

export function ChoiceSetting({ bound, path, label, hint, options, fallback = "" }: Common & { options: SelectOption[]; fallback?: string }) {
  const value = asText(bound.get(path)) || fallback
  const all = options.some((o) => o.value === value) ? options : [...options, { value, label: `${value} (not found)` }]
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))}>
      <Select value={value} options={all} onChange={(v) => { bound.set(path, v === fallback ? undefined : v); bound.editor.seal() }} />
    </Setting>
  )
}

/** A list of short strings, typed with commas. */
export function ListSetting({ bound, path, label, hint, placeholder }: Common) {
  const value = bound.get(path)
  const text = Array.isArray(value) ? value.map(asText).join(", ") : asText(value)
  // What was typed, commas and all: one at the end changes nothing in the file, and has to stay.
  const [typed, setTyped] = useState("")
  const same = splitList(typed).join(", ") === text
  return (
    <Setting label={label} name={path.join(".")} hint={hint ?? "Separate with commas."} problems={bound.problems(path.join("."))} onBlur={() => { setTyped(""); bound.editor.seal() }}>
      <Input value={same ? typed : text} placeholder={placeholder} mono onChange={(v) => { setTyped(v); bound.set(path, splitList(v)) }} />
    </Setting>
  )
}

export function CheckList({ label, name, options, chosen, onChange, empty, problems }: { label: string; name: string; options: string[]; chosen: string[]; onChange: (next: string[]) => void; empty: string; problems?: Problem[] }) {
  const all = [...options, ...chosen.filter((c) => !options.includes(c))]
  return (
    <fieldset className="of-ed-checks">
      <legend><span>{label}</span><code aria-hidden="true">{name}</code></legend>
      {all.length ? all.map((option) => (
        <label key={option}>
          <input type="checkbox" checked={chosen.includes(option)} onChange={(e) => onChange(e.target.checked ? [...chosen, option] : chosen.filter((c) => c !== option))} />
          <span>{option}</span>
        </label>
      )) : <p>{empty}</p>}
      {problems?.map((p, i) => <p key={i} className="error" role="alert">{p.message}</p>)}
    </fieldset>
  )
}

export function SwitchSetting({ bound, path, label, fallback, hint }: Common & { fallback: boolean }) {
  const value = bound.get(path)
  const on = typeof value === "boolean" ? value : fallback
  return (
    <div className="of-ed-setting">
      <code className="of-ed-key" aria-hidden="true">{path.join(".")}</code>
      <Switch checked={on} label={label} onChange={(next) => { bound.set(path, next === fallback ? undefined : next); bound.editor.seal() }} />
      {hint ? <p className="of-ed-hint">{hint}</p> : null}
    </div>
  )
}

export function More({ children, label = "More settings" }: { children: ReactNode; label?: string }) {
  return (
    <details className="of-ed-more">
      <summary>{label}</summary>
      <div className="of-ed-fields">{children}</div>
    </details>
  )
}
