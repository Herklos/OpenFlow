// What `records forget` searches for, and which of it is enough by itself to empty a run or clean a file.
import { listRecords, type StoredRecord } from "../records/store.ts"
import { readLog } from "../records/log.ts"
import { mergedInto } from "../records/merge/merged.ts"
import type { Json, KindDef, LoadedKind } from "../types.ts"
import { bodyIsPersonal, bodyValues, personalNames, titleIsPersonal } from "./fields.ts"
import { found, foundIn, MIN_CHARS, needle, type Needle } from "./match.ts"

/** Shorter than this, or held by this many other records of the kind, a value does not say who is meant. */
const WEAK_CHARS = 4
const SHARED = 3

type Wanted = [label: string, value: Json]

/** `with`: the records that are forgotten in the same plan, which do not make a value shared. */
export function searched(root: string, kinds: LoadedKind[], def: KindDef, record: StoredRecord, together = new Set<string>()): { needles: Needle[]; short: string[] } {
  const names = personalNames(def.fields)
  const own: Wanted[] = names.map((name) => [name, record.fields[name] ?? null])
  const titles: Json[] = [record.title]
  if (bodyIsPersonal(def)) own.push(["body", bodyValues(record.body)])
  // What a value was before is still a way to find the person.
  for (const { changes } of readLog(root, def.name, record.id).entries) {
    for (const [name, pair] of Object.entries(changes ?? {})) {
      for (const value of pair) {
        if (name === "title") titles.push(value)
        else if (names.includes(name)) own.push([name, value])
        else if (name === "body" && bodyIsPersonal(def) && typeof value === "string") own.push([name, bodyValues(value)])
      }
    }
  }
  const others = listRecords(root, def.name, kinds).records.filter((r) => r.id !== record.id && !together.has(r.id))
  const shared = (one: Needle) => others.filter((r) => foundIn([one], [r.title, r.fields, r.body]).size).length >= SHARED

  const out = new Map<string, Needle>()
  const short = new Set<string>()
  const add = (label: string, value: unknown, personal: (made: Needle) => boolean) => {
    const made = needle(label, value)
    if (!made) {
      if (typeof value === "string" && value.trim() && value.trim().length < MIN_CHARS) short.add(label)
      return
    }
    const weak = label !== "record id" && (made.text.length < WEAK_CHARS || !personal(made) || shared(made))
    const key = made.text.toLowerCase()
    // The same text from two places is as good as the better of them.
    if (!out.has(key) || (out.get(key)!.weak && !weak)) out.set(key, { ...made, weak })
  }
  // The ids that were merged into it name the person too.
  for (const id of [record.id, ...mergedInto(root, record.id)]) add("record id", id, () => true)
  for (const [label, value] of own) {
    const spec = Object.hasOwn(def.fields, label) ? def.fields[label]! : undefined
    // A choice among fixed words says nothing about who it is, and would match half the runs.
    if (spec && (spec.type === "boolean" || ("enum" in spec && spec.enum))) continue
    for (const one of [value].flat()) add(label, one, () => true)
  }
  const strong = [...out.values()].filter((n) => !n.weak && n.label !== "record id")
  for (const title of titles) add("title", title, (made) => titleIsPersonal(def) || found(strong, made.text).length > 0)
  return { needles: [...out.values()], short: [...short] }
}
