// `records duplicates`: pairs of one kind with the same email, phone or name. It only reads.
import type { Json, KindDef, LoadedKind } from "../../types.ts"
import { listRecords, pickKind, type StoredRecord } from "../store.ts"
import type { Duplicate } from "./types.ts"

export type { Duplicate }

/** Case, accents, punctuation and the order of the words say nothing: "Durand, Zoé" is "zoe durand". */
export const normalName = (text: string): string =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ")

const digits = (text: string) => {
  const found = text.replace(/\D/g, "")
  return found.length < 6 ? "" : text.trim().startsWith("00") ? found.slice(2) : found
}

const text = (value: Json | undefined) => (typeof value === "string" ? value.trim() : "")

const emailFields = (def: KindDef) => Object.entries(def.fields).filter(([name, spec]) => name === "email" || ("format" in spec && spec.format === "email")).map(([name]) => name)

const namesPeople = (def: KindDef) => Object.hasOwn(def.fields, "name")

function keys(def: KindDef, record: StoredRecord): [Duplicate["same"][number], string][] {
  const out: [Duplicate["same"][number], string][] = emailFields(def).map((name) => ["email", text(record.fields[name]).toLowerCase()])
  out.push(["phone", digits(text(record.fields.phone))])
  out.push(["name", normalName(text(record.fields.name) || record.title)])
  return out.filter(([, value]) => value)
}

/** The oldest of each pair comes first, as the one to keep. Without a kind: the kinds with a `name` field, where a record is someone or something. */
export function duplicates(root: string, kinds: LoadedKind[], kind?: string): Duplicate[] {
  const defs = kind === undefined ? kinds.flatMap((k) => (k.def && namesPeople(k.def) ? [k.def] : [])) : [pickKind(kinds, kind)]
  return defs.flatMap((def) => {
    const first = new Map<string, StoredRecord>()
    const out = new Map<string, Duplicate>()
    for (const record of listRecords(root, def.name, kinds).records) {
      for (const [what, value] of keys(def, record)) {
        const earlier = first.get(`${what}\0${value}`)
        if (!earlier) { first.set(`${what}\0${value}`, record); continue }
        if (earlier.id === record.id) continue
        const key = `${earlier.id} ${record.id}`
        const found = out.get(key) ?? { kind: def.name, keep: { id: earlier.id, title: earlier.title }, gone: { id: record.id, title: record.title }, same: [] }
        if (!found.same.includes(what)) found.same.push(what)
        out.set(key, found)
      }
    }
    return [...out.values()]
  })
}
