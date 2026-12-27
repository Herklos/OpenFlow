// The fields of a record as a form: the one form for values, a picker for links, and the text under it.
import { useState } from "react"
import type { KindDef } from "../../../../src/flow/types.ts"
import { GrowingText } from "../forms/controls"
import { InputsForm } from "../forms/inputs-form"
import { Field, Input } from "../ui/field"
import { Select } from "../ui/select"
import { LikeOffer } from "./like-offer"
import { LinkPicker } from "./link-picker"
import { ownTitle, splitFields, type Draft, type Errors } from "./model/form.ts"
import { offers, whoIs } from "./model/like.ts"
import { fieldTitle, orderedStatuses, statusTitle, type Refs } from "./model/records.ts"

export function RecordForm({ kind, draft, errors, refs, onChange }: { kind: KindDef; draft: Draft; errors: Errors; refs: Refs; onChange: (draft: Draft) => void }) {
  const { inputs, links } = splitFields(kind)
  const who = whoIs(inputs, draft.values, ownTitle(kind) ? draft.title : "")
  const [linked, setLinked] = useState<Refs>({})
  // In the order of the kind's file: values between two links share one form.
  const parts: (string[] | { name: string; spec: (typeof links)[number][1] })[] = []
  for (const name of Object.keys(kind.fields)) {
    const link = links.find(([n]) => n === name)
    const last = parts[parts.length - 1]
    if (link) parts.push({ name, spec: link[1] })
    else if (Object.hasOwn(inputs, name)) Array.isArray(last) ? last.push(name) : parts.push([name])
  }
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      {ownTitle(kind) ? (
        <Field label="Title" error={errors.title}><Input value={draft.title} onChange={(title) => onChange({ ...draft, title })} autoFocus /></Field>
      ) : null}
      <Field label="Status"><Select value={draft.status} onChange={(status) => onChange({ ...draft, status })} options={orderedStatuses(kind).map((s) => ({ value: s.id, label: statusTitle(kind, s.id) }))} /></Field>
      {parts.map((part) => (Array.isArray(part) ? <InputsForm key={part[0]} specs={Object.fromEntries(part.map((name) => [name, inputs[name]!]))} values={draft.values} errors={errors} onChange={(values) => onChange({ ...draft, values })} /> : (
        <Field key={part.name} label={part.spec.required ? fieldTitle(kind, part.name) : `${fieldTitle(kind, part.name)} (optional)`} hint={part.spec.description} error={errors[part.name]}>
          <LinkPicker kind={part.spec.kind} many={part.spec.many} label={fieldTitle(kind, part.name)} value={draft.links[part.name] ?? []} refs={{ ...refs, ...linked }} onChange={(ids) => onChange({ ...draft, links: { ...draft.links, [part.name]: ids } })} />
          {offers(part.spec) && !draft.links[part.name]?.length ? <LikeOffer kind={part.spec.kind} who={who} onPick={(id, title) => { setLinked({ ...linked, [id]: { id, kind: part.spec.kind, title } as Refs[string] }); onChange({ ...draft, links: { ...draft.links, [part.name]: [id] } }) }} /> : null}
        </Field>
      )))}
      <Field label="Text (optional)" hint="Markdown works here.">
        <GrowingText label="Text" value={draft.body} onChange={(body) => onChange({ ...draft, body })} />
      </Field>
    </div>
  )
}
