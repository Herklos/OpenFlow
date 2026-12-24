// One knowledge source: files, records of a kind, or what the runs of a flow gave.
import { useState } from "react"
import type { KnowledgeSource } from "../../../../../src/flow/types.ts"
import type { KindsPayload } from "../../../../../src/flow/web/contract.ts"
import { plainName } from "../../data/format.ts"
import { Button } from "../../ui/button"
import { Field, Input, TextArea } from "../../ui/field"
import { Segmented } from "../../ui/segmented"
import { Select } from "../../ui/select"
import { Text } from "../../ui/text"
import { draftOf, sourceOf, type SourceDraft } from "./config.ts"

const TYPES = [{ value: "files", label: "Files" }, { value: "records", label: "Records" }, { value: "runs", label: "Past runs" }] as const

export function SourceForm({ name, source, taken, kinds, flows, busy, blocked, refused, onSave, onClose }: {
  name?: string
  source?: KnowledgeSource
  taken: string[]
  kinds: KindsPayload["kinds"]
  flows: Record<string, string | undefined>
  busy: boolean
  blocked: string
  refused: string
  onSave: (name: string, source: KnowledgeSource) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<SourceDraft>(() => draftOf(name, source))
  const [errors, setErrors] = useState<ReturnType<typeof sourceOf>["errors"]>({})
  const set = (change: Partial<SourceDraft>) => { setDraft({ ...draft, ...change }); setErrors({}) }
  const kind = kinds.find((k) => k.name === draft.kind)?.def
  const offered = kind ? [...Object.entries(kind.fields).filter(([field]) => field !== "title").map(([field, spec]) => ({ value: field, label: ("title" in spec && spec.title) || plainName(field) })), { value: "body", label: "Text of the record" }] : []
  const fields = [...offered, ...draft.fields.filter((field) => !offered.some((o) => o.value === field)).map((field) => ({ value: field, label: field }))]
  const save = () => {
    const made = sourceOf(draft, taken)
    setErrors(made.errors)
    if (made.source) onSave(draft.name, made.source)
  }
  return (
    <div className="of-source-form">
      {name ? null : <Field label="Name" hint="How flows call it, such as handbook." error={errors.name}><Input value={draft.name} onChange={(value) => set({ name: value })} autoFocus /></Field>}
      <Segmented label="What it reads" value={draft.type} onChange={(type) => set({ type })} options={[...TYPES]} />
      {draft.type === "files" ? <Field label="Files" hint="One pattern a line, from the project folder, such as docs/**/*.md. * is any name, ** any folder." error={errors.paths}><TextArea rows={3} mono value={draft.paths} onChange={(paths) => set({ paths })} /></Field> : null}
      {draft.type === "runs" ? <Field label="Flow" hint="What its finished runs gave can be found." error={errors.runs}><Select value={draft.runs} onChange={(runs) => set({ runs })} options={[{ value: "", label: "Choose a flow" }, ...Object.entries(flows).map(([value, title]) => ({ value, label: title ?? value }))]} /></Field> : null}
      {draft.type === "records" ? (
        <>
          <Field label="Kind of record" error={errors.kind}><Select value={draft.kind} onChange={(value) => set({ kind: value, fields: [] })} options={[{ value: "", label: "Choose a kind" }, ...kinds.map((k) => ({ value: k.name, label: k.def?.title ?? k.name }))]} /></Field>
          <Field label="Only those where (optional)" hint="An expression, such as record.status == 'solved'."><Input mono value={draft.where} onChange={(where) => set({ where })} /></Field>
          {fields.length ? (
            <fieldset className="of-source-fields">
              <legend>Read only these fields</legend>
              <p className="of-settings-note">With none ticked it reads all. What it reads goes to the model, so leave out names and addresses of people. The title is always read.</p>
              <div className="of-checks">
                {fields.map((field) => (
                  <label key={field.value}>
                    <input type="checkbox" checked={draft.fields.includes(field.value)} onChange={(e) => set({ fields: e.target.checked ? [...draft.fields, field.value] : draft.fields.filter((f) => f !== field.value) })} />
                    <span>{field.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
        </>
      ) : null}
      {refused ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
      <div className="of-actions">
        <Button kind="primary" small busy={busy} disabled={Boolean(blocked)} title={blocked || undefined} onPress={save}>Save source</Button>
        <Button kind="quiet" small onPress={onClose}>Cancel</Button>
      </div>
    </div>
  )
}
