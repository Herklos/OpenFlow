// The one place that says what of a record or a run is personal, and takes it out of what leaves the project's
// screens: knowledge sources, digests, notifications and evaluation cases.
import { isObject } from "../def/expr-eval.ts"
import { loadKinds } from "../records/kinds.ts"
import { getRecord, kindOfId, type StoredRecord } from "../records/store.ts"
import { readRun } from "../run/read.ts"
import type { InputSpec, Json, KindDef, LoadedKind, RunState } from "../types.ts"
import { needle, replaced, scrubbed, strings, type Needle } from "./match.ts"

export const HIDDEN = "(personal)"

export const personalNames = (specs: Record<string, object>): string[] => Object.entries(specs).flatMap(([name, spec]) => ((spec as { personal?: boolean }).personal ? [name] : []))

/** The title is personal when the kind says so, or when it is taken from a field that is. */
export const titleIsPersonal = (def: KindDef) => !!def.personal?.includes("title") || personalNames(def.fields).includes(def.title_field)
export const bodyIsPersonal = (def: KindDef) => !!def.personal?.includes("body")
export const holdsPersonal = (def: KindDef) => !!def.personal?.length || personalNames(def.fields).length > 0

/** A body is prose: what a run copies of it is a line, not the whole. Headings and short lines say nothing by themselves. */
export function bodyValues(body: string): string[] {
  const lines = body.split("\n").map((line) => line.trim()).filter((line) => line.length >= 20 && !line.startsWith("#"))
  return body.trim() ? [...new Set([body.trim(), ...lines])] : []
}

function needlesOf(values: Json[]): Needle[] {
  return values.flatMap((value) => [...strings(value)].flatMap((text) => needle("personal", text) ?? []))
}

type Held = Pick<StoredRecord, "title" | "fields"> & { body?: string }

function recordValues(def: KindDef, record: Held, names = personalNames(def.fields), title = titleIsPersonal(def), body = bodyIsPersonal(def)): Json[] {
  return [...names.flatMap((name) => record.fields[name] ?? []), ...(title ? [record.title] : []), ...(body ? bodyValues(record.body ?? "") : [])]
}

/** The record as it may be shown outside. `named` are the fields, `title` or `body` a person asked for by name. */
export function publicRecord(def: KindDef, record: StoredRecord, named: string[] = []): { title: string; fields: Record<string, Json>; body: string } {
  const hidden = personalNames(def.fields).filter((name) => !named.includes(name))
  const hideTitle = titleIsPersonal(def) && !named.includes(def.title_field) && !named.includes("title")
  const hideBody = bodyIsPersonal(def) && !named.includes("body")
  if (!hidden.length && !hideTitle && !hideBody) return { title: record.title, fields: record.fields, body: record.body }
  const needles = needlesOf(recordValues(def, record, hidden, hideTitle, hideBody))
  const fields = Object.fromEntries(Object.entries(record.fields).filter(([name]) => !hidden.includes(name)).map(([name, value]) => [name, scrubbed(needles, value, HIDDEN)]))
  return { title: hideTitle ? record.id : replaced(needles, record.title, HIDDEN), fields, body: hideBody ? "" : replaced(needles, record.body, HIDDEN) }
}

function fromId(root: string, kinds: LoadedKind[], id: unknown): Json[] {
  if (typeof id !== "string") return []
  try {
    const def = kindOfId(kinds, id)
    if (!holdsPersonal(def)) return []
    const record = getRecord(root, def, id)?.record
    return record ? recordValues(def, record) : []
  } catch { return [] }
}

function ownValues(root: string, kinds: LoadedKind[], run: RunState): Json[] {
  const given = (specs: Record<string, InputSpec>, values: Record<string, Json>) =>
    Object.entries(specs).flatMap(([name, spec]) => (spec.personal ? [values[name] ?? null] : spec.kind ? fromId(root, kinds, values[name]) : []))
  const out = given(run.def.inputs, run.inputs)
  for (const node of run.def.nodes) {
    const output = run.nodes[node.id]?.output
    if (node.type === "human") {
      for (const one of [output].flat()) if (isObject(one) && isObject(one.fields)) out.push(...given(node.fields, one.fields as Record<string, Json>))
    } else if (node.type === "record") {
      for (const one of [output].flat(2)) {
        if (!isObject(one)) continue
        const def = kinds.find((k) => k.name === node.kind)?.def
        if (def && isObject(one.fields)) out.push(...recordValues(def, { title: String(one.title ?? ""), fields: one.fields as Record<string, Json>, body: String(one.body ?? "") }))
      }
    }
  }
  return out
}

/** What is personal in a run and in the runs that called it. */
export function runNeedles(root: string, run: RunState): Needle[] {
  const kinds = loadKinds(root)
  const values: Json[] = []
  for (let at: RunState | undefined = run; at; ) {
    values.push(...ownValues(root, kinds, at))
    try { at = at.parent ? readRun(root, at.parent.run) : undefined } catch { at = undefined }
  }
  return needlesOf(values)
}

export const hide = (needles: Needle[], text: string) => (needles.length ? replaced(needles, text, HIDDEN) : text)
export const hideIn = (needles: Needle[], value: Json): Json => (needles.length ? scrubbed(needles, value, HIDDEN) : value)

/** `hide` over the texts of one run, read once and only when the run is there. */
export function hiding(root: string, id: string): (text: string) => string {
  let run: RunState | undefined
  try { run = readRun(root, id) } catch { /* a damaged journal has no text to show either */ }
  if (!run) return (text) => text
  const needles = runNeedles(root, run)
  return (text) => hide(needles, text)
}
