// Controls bound to one value of the file, with the problems that belong to it.
import { useRef, useState, type ReactNode } from "react"
import type { Problem } from "../../../../../src/flow/types.ts"
import type { Ref } from "../model/available.ts"
import { at } from "../model/problems.ts"
import { RefPicker, Setting } from "../ui/controls"
import { Button, Input, Select, TextArea, type SelectOption } from "../../ui"
import { valueAt, type Path, type Plain } from "./ops.ts"
import type { FileEditor } from "./use-file-editor.ts"

export type Where = { editor: FileEditor; path: Path }

export const textAt = (editor: FileEditor, path: Path): string => {
  const value = valueAt(editor.data, path)
  return value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value)
}
export const problemsAt = (editor: FileEditor, path: Path): Problem[] => at(editor.problems, undefined, path.join("."))
export const write = (editor: FileEditor, path: Path, value: Plain | undefined, label?: string) =>
  editor.apply((text) => editor.set(text, path, value), label ?? `Edit ${String(path[path.length - 1])}`, path.join("."))

/** The problems of `path` that no field below shows: the map itself, and keys the form does not have. */
export function Rest({ editor, path, known }: Where & { known: string[] }) {
  const prefix = path.join(".")
  const rest = editor.problems.filter((p) => p.path === prefix || (p.path.startsWith(`${prefix}.`) && !known.includes(p.path.slice(prefix.length + 1).split(".")[0]!)))
  return <Errors problems={rest} />
}

export function Errors({ problems }: { problems: Problem[] }) {
  return <>{problems.map((p, i) => <p key={i} className={p.severity === "error" ? "of-ed-error" : "of-ed-hint"} role="alert">{p.message}</p>)}</>
}

type Common = Where & { label: string; hint?: string; placeholder?: string; mono?: boolean }

export function TextField({ editor, path, label, hint, placeholder, mono, long }: Common & { long?: boolean }) {
  const Control = long ? TextArea : Input
  return (
    <Setting label={label} hint={hint} problems={problemsAt(editor, path)} onBlur={editor.seal}>
      <Control value={textAt(editor, path)} onChange={(v: string) => write(editor, path, v)} placeholder={placeholder} mono={mono} />
    </Setting>
  )
}

export function NumberField({ editor, path, label, hint, placeholder }: Common) {
  return (
    <Setting label={label} hint={hint} problems={problemsAt(editor, path)} onBlur={editor.seal}>
      <Input inputMode="numeric" value={textAt(editor, path)} placeholder={placeholder} onChange={(v) => { if (/^\d*$/.test(v)) write(editor, path, v === "" ? undefined : Number(v)) }} />
    </Setting>
  )
}

/** A select over a value the caller works out. A value it does not offer is said, not dropped. */
export function Choose({ label, hint, value, options, problems, onChange }: { label: string; hint?: string; value: string; options: SelectOption[]; problems: Problem[]; onChange: (next: string) => void }) {
  const all = options.some((o) => o.value === value) ? options : [...options, { value, label: value ? `${value} (not found)` : "Choose one" }]
  return (
    <Setting label={label} hint={hint} problems={problems}>
      <Select value={value} options={all} onChange={onChange} />
    </Setting>
  )
}

export function SelectField({ editor, path, label, hint, options }: Common & { options: SelectOption[] }) {
  return <Choose label={label} hint={hint} value={textAt(editor, path)} options={options} problems={problemsAt(editor, path)} onChange={(v) => { write(editor, path, v); editor.seal() }} />
}

/** An expression, with a menu that puts an input or a step's output at the cursor. */
export function ExprField({ editor, path, label, hint, placeholder, refs, from }: Common & { refs: Ref[]; from?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const value = textAt(editor, path)
  const insert = (ref: string) => {
    const field = box.current?.querySelector("input")
    const start = field?.selectionStart ?? value.length
    const end = field?.selectionEnd ?? value.length
    write(editor, path, value.slice(0, start) + ref + value.slice(end))
    editor.seal()
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(start + ref.length, start + ref.length) })
  }
  return (
    <div ref={box}>
      <Setting label={label} hint={hint} problems={problemsAt(editor, path)} onBlur={editor.seal}>
        <Input mono value={value} onChange={(v) => write(editor, path, v)} placeholder={placeholder} />
      </Setting>
      <RefPicker refs={refs} onPick={insert} from={from} />
    </div>
  )
}

/** A value that is committed when the field is left, so a half-typed name never renames anything. */
export function CommitField({ value, label, hint, placeholder, plain, disabled, problems, onCommit }: { placeholder?: string; /** Words, not a name in a file. */ plain?: boolean; disabled?: boolean; value: string; label: string; hint?: string; problems?: Problem[]; onCommit: (next: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const commit = () => { if (typed !== null && typed !== value) onCommit(typed); setTyped(null) }
  return (
    <Setting label={label} hint={hint} problems={problems} onBlur={commit}>
      <Input mono={!plain} placeholder={placeholder} disabled={disabled} value={typed ?? value} onChange={setTyped} onEnter={commit} />
    </Setting>
  )
}

export function Icon({ d }: { d: string }) {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
}

/** Up, down and remove for one item of an ordered list. */
export function Order({ name, index, count, onMove, onRemove }: { name: string; index: number; count: number; onMove: (to: number) => void; onRemove?: () => void }) {
  return (
    <span className="of-order">
      <Button kind="quiet" small label={`Move ${name} up`} disabled={index === 0} onPress={() => onMove(index - 1)}><Icon d="M3 8.500 7 4.500l4 4" /></Button>
      <Button kind="quiet" small label={`Move ${name} down`} disabled={index >= count - 1} onPress={() => onMove(index + 1)}><Icon d="M3 5.500 7 9.500l4-4" /></Button>
      {onRemove ? <Button kind="quiet" small label={`Remove ${name}`} onPress={onRemove}><Icon d="M3.500 3.500l7 7M10.500 3.500l-7 7" /></Button> : null}
    </span>
  )
}

/** One item of a list. With `brief`, it is closed and says what it holds in a line; an empty one starts open. */
export function Item({ title, order, brief, problems = false, children }: { title: string; order: ReactNode; brief?: string; problems?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!brief)
  const shown = open || problems
  return (
    <fieldset className="of-ed-block">
      <legend className="of-hidden">{title}</legend>
      <div className="head">
        {brief === undefined ? <h3>{title}</h3> : (
          <h3><button type="button" className="of-ed-open" aria-expanded={shown} onClick={() => setOpen(!shown)}>
            <Icon d={shown ? "M3 5.500 7 9.500l4-4" : "M5.500 3 9.500 7l-4 4"} />
            <span>{title}{shown ? null : <small>{brief}</small>}</span>
          </button></h3>
        )}
        {order}
      </div>
      {shown ? children : null}
    </fieldset>
  )
}
