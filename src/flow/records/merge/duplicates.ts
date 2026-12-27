// `records duplicates`: pairs of one kind with the same email, phone or name, and the pairs said to be two. It only reads.
import type { Json, KindDef, LoadedKind } from "../../types.ts"
import { listRecords, pickKind, type StoredRecord } from "../store.ts"
import { isTwo, readIgnored } from "./ignored.ts"
import type { Duplicate } from "./types.ts"

export type { Duplicate }

/** Case, accents, punctuation and the order of the words say nothing: "Durand, Zoé" is "zoe durand". */
export const normalName = (text: string): string =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ")

export const digits = (text: string) => {
  const found = text.replace(/\D/g, "")
  return found.length < 6 ? "" : text.trim().startsWith("00") ? found.slice(2) : found
}

const text = (value: Json | undefined) => (typeof value === "string" ? value.trim() : "")

export const emailFields = (def: KindDef) => Object.entries(def.fields).filter(([name, spec]) => name === "email" || ("format" in spec && spec.format === "email")).map(([name]) => name)

const namesPeople = (def: KindDef) => Object.hasOwn(def.fields, "name")

function keys(def: KindDef, record: StoredRecord): [Duplicate["same"][number], string][] {
  const out: [Duplicate["same"][number], string][] = emailFields(def).map((name) => ["email", text(record.fields[name]).toLowerCase()])
  out.push(["phone", digits(text(record.fields.phone))])
  out.push(["name", normalName(text(record.fields.name) || record.title)])
  return out.filter(([, value]) => value)
}

const defsOf = (kinds: LoadedKind[], kind?: string) => (kind === undefined ? kinds.flatMap((k) => (k.def && namesPeople(k.def) ? [k.def] : [])) : [pickKind(kinds, kind)])

/**
 * The older of each pair comes first, as the one to keep: the oldest with that value that was not said to be someone
 * else. Without a kind: the kinds with a `name` field, where a record is someone or something.
 */
export function duplicates(root: string, kinds: LoadedKind[], kind?: string): Duplicate[] {
  const ignored = readIgnored(root)
  return defsOf(kinds, kind).flatMap((def) => {
    const seen = new Map<string, StoredRecord[]>()
    const out = new Map<string, Duplicate>()
    for (const record of listRecords(root, def.name, kinds).records) {
      for (const [what, value] of keys(def, record)) {
        const same = seen.get(`${what}\0${value}`) ?? []
        seen.set(`${what}\0${value}`, [...same, record])
        const earlier = same.find((one) => one.id !== record.id && !isTwo(ignored, one, record))
        if (!earlier) continue
        const key = `${earlier.id} ${record.id}`
        const found = out.get(key) ?? { kind: def.name, keep: { id: earlier.id, title: earlier.title }, gone: { id: record.id, title: record.title }, same: [] }
        if (!found.same.includes(what)) found.same.push(what)
        out.set(key, found)
      }
    }
    return [...out.values()]
  })
}

/** The pairs that are not asked about, as long as neither record has changed. */
export function ignoredPairs(root: string, kinds: LoadedKind[], kind?: string): Duplicate[] {
  const ignored = readIgnored(root)
  return defsOf(kinds, kind).flatMap((def) => {
    const records = new Map(listRecords(root, def.name, kinds).records.map((r) => [r.id, r]))
    const out = new Map<string, Duplicate>()
    for (const { a, b } of ignored) {
      const [x, y] = [records.get(a), records.get(b)]
      if (!x || !y || !isTwo(ignored, x, y)) continue
      const other = keys(def, y)
      const same = [...new Set(keys(def, x).filter(([what, value]) => other.some(([w, v]) => w === what && v === value)).map(([what]) => what))]
      out.set(`${a} ${b}`, { kind: def.name, keep: { id: x.id, title: x.title }, gone: { id: y.id, title: y.title }, same })
    }
    return [...out.values()]
  })
}
