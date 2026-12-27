// Two records that are one: what stays, what goes to the history, and why they look alike. Pure.
import type { Json, KindDef } from "../../../../../src/flow/types.ts"
import type { DuplicatesPayload, MergePlanPayload } from "../../../../../src/flow/web/contract.ts"
import { fieldTitle, isBlank } from "../model/records.ts"

export type Row = { name: string; title: string; stays: Json; /** The value comes from the record that goes. */ taken: boolean; /** What the record that goes held, when it is not kept. */ goes?: Json }

const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b)

/** Fields the two do not agree on first, then the names of those they do. */
export function compare(plan: MergePlanPayload, kind: KindDef): { rows: Row[]; agreed: string[] } {
  const titleOf = (name: string) => (name === "title" ? "Title" : name === "body" ? "Text" : fieldTitle(kind, name))
  const rows: Row[] = []
  const agreed: string[] = []
  for (const { name, stays, gone, from } of plan.fields) {
    // The title is a copy of the field the kind is called by.
    if (name === "title" && kind.title_field !== "title") continue
    const dropped = from === "keep" && !isBlank(gone) && !same(gone, stays)
    if (from === "keep" && !isBlank(gone) && !dropped) agreed.push(titleOf(name))
    else rows.push({ name, title: titleOf(name), stays, taken: from === "gone", ...(dropped ? { goes: gone } : {}) })
  }
  const order = (row: Row) => (row.goes !== undefined ? 0 : row.taken ? 1 : 2)
  return { rows: rows.sort((a, b) => order(a) - order(b)), agreed }
}

/** Kinds where a record is someone or something with a name. Two tasks may well have the same title. */
export const mayDouble = (kind: KindDef): boolean =>
  Object.entries(kind.fields).some(([name, spec]) => ["name", "email", "phone"].includes(name) || ("format" in spec && spec.format === "email"))

export function sameText(same: DuplicatesPayload["pairs"][number]["same"]): string {
  const words = same.map((what) => (what === "phone" ? "phone number" : what))
  return `Same ${words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? ""}`
}
