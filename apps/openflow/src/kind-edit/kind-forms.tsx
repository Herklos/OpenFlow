// The forms of the kind editor: the kind itself, one status, one field.
import type { KindPayload, KindsPayload } from "../../../../src/flow/web/contract.ts"
import { useState } from "react"
import { Choose, CommitField, Errors, problemsAt, Rest, textAt, TextField, write } from "../edit/file/fields"
import type { FileEditor } from "../edit/file/use-file-editor.ts"
import { asText, Setting } from "../edit/ui/controls"
import { plural } from "../model/format.ts"
import { parseNumber } from "../model/inputs.ts"
import { TextArea } from "../ui/field"
import { Switch } from "../ui/field"
import { ShareOf } from "./share"
import { fieldNameProblem, fieldsOf, renameField, setShape, setStatus, shapeOf, SHAPES, statusesOf, titleOf, type Field, type ShapeId, type Status } from "./model.ts"

type Common = { editor: FileEditor; payload: KindPayload; onRename: (from: string, to: string) => void }

const Used = ({ count, what }: { count: number; what: string }) => (count ? <p className="of-ed-hint">{plural(count, "record")} {count === 1 ? "has" : "have"} {what}.</p> : null)

const KNOWN = ["title", "description", "prefix", "title_field", "statuses", "fields", "keep_for", "after", "repeat"]

export function KindForm({ editor, payload }: Omit<Common, "onRename">) {
  const { total } = payload.used
  const texts = fieldsOf(editor.data).filter((f) => f.spec.type === "string")
  const listed = editor.problems.filter((p) => (p.path === "" || !KNOWN.includes(p.path.split(".")[0]!) || p.path === "statuses" || p.path === "fields"))
  return (
    <div className="of-ed-fields">
      <h2>Kind of record</h2>
      <Errors problems={listed} />
      <TextField editor={editor} path={["title"]} label="Title" hint="In the plural, as a list is called" placeholder={editor.name} />
      <TextField editor={editor} path={["description"]} label="Description" long />
      <CommitField label="Prefix" value={textAt(editor, ["prefix"])} problems={problemsAt(editor, ["prefix"])}
        hint={total ? `The ids of ${plural(total, "record")} start with it, so it stays.` : "Ids start with it, such as INV-1"}
        disabled={total > 0} onCommit={(next) => { write(editor, ["prefix"], next.toUpperCase()); editor.seal() }} />
      <Choose label="Records are called by" value={textAt(editor, ["title_field"])} problems={problemsAt(editor, ["title_field"])}
        options={[{ value: "", label: "A title of their own" }, ...texts.map((f) => ({ value: f.name, label: titleOf(f) }))]}
        onChange={(next) => { write(editor, ["title_field"], next || undefined); editor.seal() }} />
      <Keeping editor={editor} />
      <Repeating editor={editor} />
    </div>
  )
}

/** How long a record is kept. Past it a record is listed, and a person removes it. */
function Keeping({ editor }: { editor: FileEditor }) {
  const time = textAt(editor, ["keep_for"])
  const dates = fieldsOf(editor.data).filter(isDate)
  return (
    <>
      <CommitField label="Keep a record for (optional)" hint="Such as 180d. Past that it is listed as due to go. Nothing is removed by itself." placeholder="180d" value={time} problems={problemsAt(editor, ["keep_for"])}
        onCommit={(next) => { write(editor, ["keep_for"], next.trim() || undefined); if (!next.trim()) write(editor, ["after"], undefined); editor.seal() }} />
      {time ? <Choose label="Counted from" value={textAt(editor, ["after"]) || "updated"} problems={problemsAt(editor, ["after"])}
        options={[{ value: "updated", label: "The last change" }, { value: "status", label: "The day it was finished" }, ...dates.map((f) => ({ value: f.name, label: titleOf(f) }))]}
        onChange={(next) => { write(editor, ["after"], next === "updated" ? undefined : next); editor.seal() }} /> : null}
    </>
  )
}

const isDate = (f: Field) => f.spec.type === "string" && (f.spec.format === "date" || f.spec.format === "datetime")

const RHYTHMS = ["day", "week", "2 weeks", "month", "3 months", "year"] as const
/** A field whose choices are all lengths of time. */
const isRhythm = (f: Field) => Array.isArray(f.spec.enum) && f.spec.enum.length > 0 && f.spec.enum.every((v) => /^(\d+ )?(day|week|month|year)s?$/.test(asText(v)))

/** Rent, visits or maintenance are entered once. The dates that follow are worked out, so a calendar shows every one. */
function Repeating({ editor }: { editor: FileEditor }) {
  const fields = fieldsOf(editor.data)
  const dates = fields.filter(isDate)
  const words = fields.filter(isRhythm)
  const on = Object.hasOwn(editor.data as object, "repeat")
  const from = textAt(editor, ["repeat", "from"])
  const pick = (key: string) => (next: string) => { write(editor, ["repeat", key], next || undefined); editor.seal() }
  const can = dates.length > 0
  // How often is a choice of each record. A kind that has no such field gets one.
  const start = () => {
    const name = words[0]?.name ?? ["every", "repeats", "how_often"].find((n) => !fields.some((f) => f.name === n)) ?? "repeat_every"
    editor.apply((text) => {
      const ready = words[0] ? text : editor.set(text, ["fields", name], { type: "string", title: "How often", enum: [...RHYTHMS] })
      return editor.set(ready, ["repeat"], { from: dates[0]!.name, every: name })
    }, "Let its date come back")
  }
  const offer = (list: Field[]) => list.map((f) => ({ value: f.name, label: titleOf(f) }))
  return (
    <>
      <div className="of-ed-setting">
        <Switch label="Its date comes back" checked={on} disabled={!on && !can} onChange={(next) => { if (next) start(); else write(editor, ["repeat"], undefined); editor.seal() }} />
        <p className="of-ed-hint">{on || can ? "For rent, visits or maintenance: the record is entered once, and the calendar shows each date." : "Add a date field first."}</p>
      </div>
      {on ? (
        <>
          <Errors problems={editor.problems.filter((p) => p.path === "repeat")} />
          <Choose label="First date" value={from} problems={problemsAt(editor, ["repeat", "from"])} options={offer(dates)} onChange={pick("from")} />
          <Choose label="How often is said by" hint="A choice such as week, month or 3 months, picked in each record" value={textAt(editor, ["repeat", "every"])} problems={problemsAt(editor, ["repeat", "every"])} options={offer(words)} onChange={pick("every")} />
          <Choose label="Last date" value={textAt(editor, ["repeat", "until"])} problems={problemsAt(editor, ["repeat", "until"])} options={[{ value: "", label: "It has no end" }, ...offer(dates.filter((f) => f.name !== from))]} onChange={pick("until")} />
        </>
      ) : null}
    </>
  )
}

export function StatusForm({ editor, payload, status, index, onRename }: Common & { status: Status; index: number }) {
  const count = payload.used.statuses[status.id] ?? 0
  const [wrong, setWrong] = useState("")
  const change = (key: "title" | "done", value: string | boolean | undefined) => editor.apply((text) => setStatus(text, index, key, value), `Edit ${key}`, `statuses.${index}.${key}`)
  const commit = (next: string) => {
    const problem = !/^[a-z][a-z0-9_-]*$/.test(next) ? "Use small letters, digits, - and _, starting with a letter." : statusesOf(editor.data).some((s, i) => i !== index && s.id === next) ? "Another status has this name." : ""
    setWrong(problem)
    if (problem || !editor.apply((text) => setStatus(text, index, "id", next), "Rename a status")) return
    editor.seal()
    onRename(status.id, next)
  }
  return (
    <div className="of-ed-fields">
      <h2>{titleOf(status)}</h2>
      <Used count={count} what="this status" />
      <Errors problems={editor.problems.filter((p) => p.path === `statuses.${index}`)} />
      <TextTitle editor={editor} value={status.title ?? ""} placeholder={titleOf({ id: status.id })} onChange={(next) => change("title", next || undefined)} />
      <div className="of-ed-setting">
        <Switch label="Finished: a record here needs no more work" checked={status.done} onChange={(next) => { change("done", next || undefined); editor.seal() }} />
        <p className="of-ed-hint">Finished records count as closed, and their dates are never late.</p>
      </div>
      <CommitField label="Name in files" hint="Flows use it. Changing it changes the records too." value={status.id} problems={wrong ? [{ path: "", message: wrong, severity: "error" }] : undefined} onCommit={commit} />
      {index === 0 ? <p className="of-ed-hint">A new record starts here, because this status is the first.</p> : null}
    </div>
  )
}

function TextTitle({ editor, value, placeholder, onChange }: { editor: FileEditor; value: string; placeholder: string; onChange: (next: string) => void }) {
  return <CommitField plain label="Title" value={value} placeholder={placeholder} onCommit={(next) => { onChange(next.trim()); editor.seal() }} />
}

/** One choice a line. It is written when the box is left, so that a comma or an empty line on the way is no error. */
function Choices({ editor, path, label, value }: { editor: FileEditor; path: string[]; label: string; value: unknown }) {
  const written = Array.isArray(value) ? value.map((v) => asText(v)).join("\n") : ""
  const [typed, setTyped] = useState<string | null>(null)
  const commit = () => {
    if (typed !== null && typed !== written) { write(editor, path, [...new Set(typed.split("\n").map((l) => l.trim()).filter(Boolean))]); editor.seal() }
    setTyped(null)
  }
  return <Setting label={label} hint="One on each line" problems={problemsAt(editor, path)} onBlur={commit}><TextArea value={typed ?? written} rows={Math.min(12, Math.max(3, (typed ?? written).split("\n").length + 1))} onChange={setTyped} /></Setting>
}

/** A number of any size: a limit can be below zero, and an amount has cents. */
function AmountField({ editor, path, label, placeholder, hint }: { editor: FileEditor; path: string[]; label: string; placeholder?: string; hint?: string }) {
  const [wrong, setWrong] = useState("")
  const commit = (next: string) => {
    const n = parseNumber(next)
    const bad = next.trim() !== "" && n === undefined
    setWrong(bad ? "Enter a number such as 1250 or 12.5" : "")
    if (!bad) { write(editor, path, n); editor.seal() }
  }
  return <CommitField plain label={label} hint={hint} placeholder={placeholder} value={textAt(editor, path)} problems={wrong ? [{ path: "", message: wrong, severity: "error" }] : problemsAt(editor, path)} onCommit={commit} />
}

const FIELD_KEYS = ["title", "description", "type", "format", "unit", "enum", "items", "kind", "many", "deadline", "default", "required", "personal", "min", "max", "share_of", "unit_from"]

export function FieldForm({ editor, payload, field, kinds, onRename }: Common & { field: Field; kinds: KindsPayload["kinds"] }) {
  const { name, spec } = field
  const at = ["fields", name]
  const shape = shapeOf(spec)
  const count = payload.used.fields[name] ?? 0
  const texts = fieldsOf(editor.data).filter((f) => f.name !== name && ["text", "choice"].includes(shapeOf(f.spec) ?? ""))
  const [wrong, setWrong] = useState("")
  const flag = (key: string, next: boolean) => { write(editor, [...at, key], next || undefined); editor.seal() }
  const commit = (next: string) => {
    const problem = fieldNameProblem(next, fieldsOf(editor.data).map((f) => f.name).filter((other) => other !== name))
    setWrong(problem)
    if (problem || !editor.apply((text) => renameField(text, name, next), "Rename a field")) return
    editor.seal()
    onRename(name, next)
  }
  return (
    <div className="of-ed-fields">
      <h2>{titleOf(field)}</h2>
      <Used count={count} what="a value here" />
      <Rest editor={editor} path={at} known={FIELD_KEYS} />
      <TextTitle editor={editor} value={asText(spec.title)} placeholder={titleOf({ name })} onChange={(next) => write(editor, [...at, "title"], next || undefined)} />
      <Choose label="Holds" value={shape ?? "other"} problems={[...problemsAt(editor, [...at, "type"]), ...problemsAt(editor, [...at, "format"])]}
        hint={count && shape ? "Values that do not fit a new choice are reported and are not changed." : undefined}
        options={[...SHAPES.map((s) => ({ value: s.id, label: s.name })), ...(shape ? [] : [{ value: "other", label: "Something set in the YAML" }])]}
        onChange={(next) => { if (next !== "other") { editor.apply((text) => setShape(text, name, spec, next as ShapeId), "Change what a field holds"); editor.seal() } }} />
      {shape === "choice" ? <Choices editor={editor} path={[...at, "enum"]} label="Choices" value={spec.enum} /> : null}
      {shape === "list" ? <Choices editor={editor} path={[...at, "items"]} label="Words to pick from (optional)" value={spec.items} /> : null}
      {shape === "money" ? <TextField editor={editor} path={[...at, "unit"]} label="Currency" placeholder="EUR" /> : null}
      {shape === "number" ? <TextField editor={editor} path={[...at, "unit"]} label="Unit" placeholder="kg, hours" /> : null}
      {(shape === "money" || shape === "number") && (texts.length || spec.unit_from) ? (
        <Choose label={shape === "money" ? "The currency is in" : "The unit is in"} hint="For records in different ones. Totals then keep them apart, and the one above stands where the record says none." value={asText(spec.unit_from)} problems={problemsAt(editor, [...at, "unit_from"])}
          options={[{ value: "", label: "Always the one above" }, ...texts.map((f) => ({ value: f.name, label: titleOf(f) }))]} onChange={(next) => { write(editor, [...at, "unit_from"], next || undefined); editor.seal() }} />
      ) : null}
      {shape === "link" ? (
        <>
          <Choose label="Of the kind" value={asText(spec.kind)} problems={problemsAt(editor, [...at, "kind"])} options={kinds.map((k) => ({ value: k.name, label: k.def?.title ?? k.name }))} onChange={(next) => { write(editor, [...at, "kind"], next); editor.seal() }} />
          <Switch label="It can name several" checked={spec.many === true} onChange={(next) => flag("many", next)} />
        </>
      ) : null}
      {shape === "date" || shape === "datetime" ? (
        <div className="of-ed-setting">
          <Switch label="It is a deadline" checked={spec.deadline === true} onChange={(next) => flag("deadline", next)} />
          <p className="of-ed-hint">An open record past this day is marked late.</p>
        </div>
      ) : null}
      {shape === "choice" ? <Choose label="A new record has" value={asText(spec.default)} problems={problemsAt(editor, [...at, "default"])} options={[{ value: "", label: "Nothing until somebody picks" }, ...(Array.isArray(spec.enum) ? spec.enum : []).map((v) => ({ value: asText(v), label: asText(v) }))]} onChange={(next) => { write(editor, [...at, "default"], next || undefined); editor.seal() }} /> : null}
      {shape === "text" ? <TextField editor={editor} path={[...at, "default"]} label="A new record has" placeholder="Nothing until somebody types it" /> : null}
      {shape === "number" || shape === "money" || shape === "percent" ? <AmountField editor={editor} path={[...at, "default"]} label="A new record has" placeholder="Nothing until somebody types it" /> : null}
      {shape === "number" || shape === "money" || shape === "percent" ? (
        <>
          <AmountField editor={editor} path={[...at, "min"]} label="At least" placeholder="No limit" />
          <AmountField editor={editor} path={[...at, "max"]} label="At most" placeholder="No limit" hint="A flow or a person that goes past a limit is refused, and nothing is changed." />
          <ShareOf editor={editor} field={field} kinds={kinds} write={(path, value) => { write(editor, path, value); editor.seal() }} problems={(path) => problemsAt(editor, path)} />
        </>
      ) : null}
      <Switch label="A record cannot be made without it" checked={spec.required === true} onChange={(next) => flag("required", next)} />
      <div className="of-ed-setting">
        <Switch label="It is about a person" checked={spec.personal === true} onChange={(next) => flag("personal", next)} />
        <p className="of-ed-hint">Then it is left out of notifications, digests and what agents look up, and is marked in exports.</p>
      </div>
      <TextField editor={editor} path={[...at, "description"]} label="Help under the field" />
      <CommitField label="Name in files" hint="Flows use it. Changing it changes the records too." value={name} problems={wrong ? [{ path: "", message: wrong, severity: "error" }] : undefined} onCommit={commit} />
    </div>
  )
}
