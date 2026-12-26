// Changing one field of several records, one gesture each. Pure.
import type { Gesture, InputSpec, Json, KindDef } from "../../../../../src/flow/types.ts"
import type { Cell } from "../../data/sheet.ts"
import { valueText } from "../../data/format.ts"
import { fieldSpec, fieldTitle, fieldValue, isBlank, isLink, linkIds, refTitle, statusTitle, type RecordRow, type Refs } from "./records.ts"

export type Refused = { id: string; why: string }

/** Fields where one value for many records makes sense: not the name of each, and not long text. */
export function sharedFields(kind: KindDef): { name: string; title: string; spec?: InputSpec }[] {
  const out: { name: string; title: string; spec?: InputSpec }[] = [{ name: "status", title: "Status" }]
  for (const [name, spec] of Object.entries(kind.fields)) {
    if (name === "title" || name === "status" || name === kind.title_field) continue
    const title = fieldTitle(kind, name)
    if (isLink(spec)) {
      if (!spec.many) out.push({ name, title, spec: { type: "string", title, kind: spec.kind, required: spec.required } as InputSpec })
    } else if (spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline") out.push({ name, title, spec: { ...spec, title, default: undefined } })
  }
  return out
}

/** What to send for each record, leaving out the ones that have the value already. */
export function bulkGestures(kind: KindDef, records: RecordRow[], name: string, value: Json): { record: RecordRow; gesture: Gesture }[] {
  return records
    .filter((record) => (name === "status" ? record.status !== value : JSON.stringify(fieldValue(record, name)) !== JSON.stringify(value)))
    .map((record) => ({ record, gesture: { type: "record", action: "update", kind: kind.name, id: record.id, base: record.hash, ...(name === "status" ? { status: String(value) } : { fields: { [name]: value } }) } }))
}

/** What starting a flow for several records asks once: its inputs without the one that takes the record. */
export const sharedInputs = (inputs: Record<string, InputSpec>, input: string): Record<string, InputSpec> =>
  Object.fromEntries(Object.entries(inputs).filter(([name]) => name !== input))

/** "Runs start for A-1 and A-2. A-3 is left out: ..." needs the ids that a flow does not take. */
export const leftOut = (chosen: { id: string }[], takes: string[]): string[] => chosen.map((r) => r.id).filter((id) => !takes.includes(id))

/** The rows as values a spreadsheet takes: numbers stay numbers, links are titles. */
export function sheetRows(kind: KindDef, names: string[], records: RecordRow[], refs: Refs): Cell[][] {
  const cell = (record: RecordRow, name: string): Cell => {
    const value = fieldValue(record, name)
    const spec = fieldSpec(kind, name)
    if (isBlank(value)) return null
    if (isLink(spec)) return linkIds(value).map((id) => refTitle(refs, id)).join(", ")
    return typeof value === "string" || typeof value === "number" ? value : valueText(value, spec)
  }
  return [["Id", "Title", "Status", ...names.map((name) => fieldTitle(kind, name))], ...records.map((r) => [r.id, r.title, statusTitle(kind, r.status), ...names.map((name) => cell(r, name))])]
}
