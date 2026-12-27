// Who a new record, a mail or a form is probably about: an offer to a person, never a fact.
import type { Json, KindDef, LoadedKind } from "../../types.ts"
import { linksOf } from "../fields.ts"
import { idNumber, listRecords, pickKind } from "../store.ts"
import { digits, emailFields, normalName } from "./duplicates.ts"

export type Given = { email?: string; phone?: string; name?: string }
export type Match = { id: string; title: string; same: ("email" | "phone" | "name")[]; /** `CON-3 Ana Silva (same email)`, for the text of a question. */ label: string }

const MOST = 10
const WEIGHT = { email: 4, phone: 2, name: 1 }
/** The fields that say who a record is about, beside its email and phone. */
const NAMES = ["name", "contact", "customer", "tenant", "reported_by"]

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "")

/** Best first: an email says more than a phone a family shares, and both more than a name two people have. */
export function matchRecords(root: string, kinds: LoadedKind[], kind: string, given: Given): Match[] {
  const def = pickKind(kinds, kind)
  const email = text(given.email).toLowerCase()
  const phone = digits(text(given.phone))
  const name = normalName(text(given.name))
  if (!email && !phone && !name) return []
  const done = new Set(def.statuses.filter((s) => s.done).map((s) => s.id))
  const found = listRecords(root, kind, kinds).records.flatMap((record) => {
    const same: Match["same"] = []
    if (email && emailFields(def).some((field) => text(record.fields[field]).toLowerCase() === email)) same.push("email")
    if (phone && digits(text(record.fields.phone)) === phone) same.push("phone")
    if (name && normalName(text(record.fields.name) || record.title) === name) same.push("name")
    if (!same.length) return []
    const match: Match = { id: record.id, title: record.title, same, label: `${record.id} ${record.title} (same ${same.join(", ")})` }
    return [{ match, score: same.reduce((sum, what) => sum + WEIGHT[what], 0), done: done.has(record.status) }]
  })
  found.sort((a, b) => b.score - a.score || Number(a.done) - Number(b.done) || idNumber(a.match.id) - idNumber(b.match.id))
  return found.slice(0, MOST).map((one) => one.match)
}

/** For each `like` link of a record that holds nothing: who it may be about. */
export function offers(root: string, kinds: LoadedKind[], def: KindDef, fields: Record<string, Json>): { field: string; matches: Match[] }[] {
  const given: Given = {
    email: emailFields(def).map((field) => text(fields[field])).find(Boolean),
    phone: text(fields.phone),
    name: NAMES.map((field) => text(fields[field])).find(Boolean),
  }
  return Object.entries(def.fields).flatMap(([field, spec]) => {
    if (spec.type !== "link" || !spec.like || linksOf(spec, fields[field]).length) return []
    if (!kinds.some((k) => k.name === spec.kind && k.def)) return []
    const matches = matchRecords(root, kinds, spec.kind, given)
    return matches.length ? [{ field, matches }] : []
  })
}
