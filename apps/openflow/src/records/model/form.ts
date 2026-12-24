// A record as the form holds it, and the gesture that saves it. Pure.
import type { FieldSpec, FlowRecord, Gesture, InputSpec, Json, KindDef } from "../../../../../src/flow/types.ts"
import { coerceForm, initialForm, type FormValues } from "../../model/inputs.ts"
import { fieldTitle, fieldValue, isLink, linkIds } from "./records.ts"

type LinkSpec = Extract<FieldSpec, { type: "link" }>
export type Draft = { title: string; status: string; values: FormValues; links: Record<string, string[]>; body: string }
export type Errors = Record<string, string>

export function splitFields(kind: KindDef): { inputs: Record<string, InputSpec>; links: [string, LinkSpec][] } {
  const inputs: Record<string, InputSpec> = {}
  const links: [string, LinkSpec][] = []
  for (const [name, spec] of Object.entries(kind.fields)) {
    if (name === "title" || name === "status") continue
    if (isLink(spec)) links.push([name, spec])
    else inputs[name] = spec
  }
  return { inputs, links }
}

/** Whether the title is typed by itself. A kind whose `title_field` is one of its fields takes it from there. */
export const ownTitle = (kind: KindDef) => kind.title_field === "title" || !Object.hasOwn(kind.fields, kind.title_field)

export function startDraft(kind: KindDef, record?: FlowRecord): Draft {
  const { inputs, links } = splitFields(kind)
  const shown = !record ? inputs : Object.fromEntries(Object.entries(inputs).map(([name, spec]) => {
    const value = fieldValue(record, name)
    return [name, { ...spec, default: value === null ? undefined : value }]
  }))
  return {
    title: record?.title ?? "",
    status: record?.status ?? kind.statuses[0]?.id ?? "",
    values: initialForm(shown),
    links: Object.fromEntries(links.map(([name]) => [name, record ? linkIds(fieldValue(record, name)) : []])),
    body: record?.body ?? "",
  }
}

/** A new record that already has some values, such as the ones the list it is added from is filtered by. */
export function startWith(kind: KindDef, given: Record<string, Json> = {}): Draft {
  const { status, title, ...fields } = given
  const known = Object.fromEntries(Object.entries(fields).filter(([name]) => Object.hasOwn(kind.fields, name)))
  const draft = startDraft(kind, { fields: known, title: String(title ?? ""), status: String(status ?? kind.statuses[0]?.id ?? ""), body: "" } as FlowRecord)
  const empty = startDraft(kind)
  return { ...draft, values: { ...empty.values, ...draft.values } }
}

/** What each error is about, by the names errors have. */
export const errorFields = (draft: Draft): Record<string, unknown> => ({ ...draft.values, ...draft.links, title: draft.title })

const linkValue = (spec: LinkSpec, ids: string[]): Json => (spec.many ? ids : ids[0] ?? null)

function check(kind: KindDef, draft: Draft): { fields: Record<string, Json>; errors: Errors } {
  const { inputs, links } = splitFields(kind)
  const { inputs: fields, errors } = coerceForm(inputs, draft.values)
  for (const [name, spec] of links) {
    const ids = draft.links[name] ?? []
    if (spec.required && !ids.length) errors[name] = "Pick one"
    if (ids.length) fields[name] = linkValue(spec, ids)
  }
  if (ownTitle(kind) && !draft.title.trim()) errors.title = "Required"
  return { fields, errors }
}

export function createGesture(kind: KindDef, draft: Draft): { gesture?: Gesture; errors: Errors } {
  const { fields, errors } = check(kind, draft)
  if (Object.keys(errors).length) return { errors }
  return { errors, gesture: { type: "record", action: "create", kind: kind.name, title: ownTitle(kind) ? draft.title.trim() : undefined, status: draft.status || undefined, fields, body: draft.body || undefined } }
}

/** Only what the person changed, so what others wrote elsewhere in the record stays. No gesture when nothing did. */
export function updateGesture(kind: KindDef, id: string, start: Draft, draft: Draft, base: string): { gesture?: Gesture; errors: Errors } {
  const { fields, errors } = check(kind, draft)
  if (Object.keys(errors).length) return { errors }
  const changed: Record<string, Json> = {}
  for (const name of new Set([...Object.keys(draft.values), ...Object.keys(start.values)])) {
    if (draft.values[name] !== start.values[name]) changed[name] = Object.hasOwn(fields, name) ? fields[name]! : null
  }
  for (const [name, ids] of Object.entries(draft.links)) {
    if (JSON.stringify(ids) !== JSON.stringify(start.links[name] ?? [])) changed[name] = Object.hasOwn(fields, name) ? fields[name]! : null
  }
  const gesture: Extract<Gesture, { type: "record" }> = { type: "record", action: "update", kind: kind.name, id, base }
  if (ownTitle(kind) && draft.title !== start.title) gesture.title = draft.title.trim()
  if (draft.status !== start.status) gesture.status = draft.status
  if (draft.body !== start.body) gesture.body = draft.body
  if (Object.keys(changed).length) gesture.fields = changed
  const empty = gesture.title === undefined && gesture.status === undefined && gesture.body === undefined && !gesture.fields
  return { errors, gesture: empty ? undefined : gesture }
}

/** What changed in a record since a person opened it, by the names on the form, and which of those the person changed as well. */
export function meanwhile(kind: KindDef, before: FlowRecord, now: FlowRecord, mine?: Gesture): { theirs: string[]; both: string[] } {
  const title = (name: string) => (name === "title" ? "Title" : name === "status" ? "Status" : name === "body" ? "Text" : fieldTitle(kind, name))
  const names = ["title", "status", "body", ...Object.keys(kind.fields).filter((name) => name !== "title" && name !== "status")]
  const at = (record: FlowRecord, name: string) => JSON.stringify(name === "title" ? record.title : name === "status" ? record.status : name === "body" ? record.body ?? "" : fieldValue(record, name))
  const theirs = names.filter((name) => at(before, name) !== at(now, name))
  const own = mine?.type === "record" ? [...Object.keys(mine.fields ?? {}), ...["title", "status", "body"].filter((name) => mine[name as "title"] !== undefined)] : []
  return { theirs: theirs.map(title), both: theirs.filter((name) => own.includes(name)).map(title) }
}
