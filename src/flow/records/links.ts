// Links between records: the target must exist, and what points at a record is found by looking.
import type { RecordRef } from "../web/contract.ts"
import type { LoadedKind } from "../types.ts"
import { linksOf, RECORD_ID } from "./fields.ts"
import { followed } from "./merge/merged.ts"
import { getRecord, kindDir, listRecords, readRecordFile, recordPath, relativeFile, type RecordProblem, type StoredRecord } from "./store.ts"

/** Why `id` cannot be a link to a record of `kind`, or nothing. */
export function linkProblem(root: string, kinds: LoadedKind[], kind: string, id: string): string | undefined {
  const def = kinds.find((k) => k.name === kind)?.def
  if (!def) return `the linked kind "${kind}" is missing or invalid`
  if (!RECORD_ID.test(id) || !id.startsWith(`${def.prefix}-`)) return `${JSON.stringify(id.slice(0, 80))} is not a record of kind "${kind}" (${def.prefix}-<number>)`
  kindDir(root, kind)
  const at = followed(root, id, (one) => !!readRecordFile(recordPath(root, kind, one)))
  if (!readRecordFile(recordPath(root, kind, at))) return `there is no record ${id}`
}

export type Backlink = { id: string; kind: string; title: string; status: string; field: string }

export function backlinks(root: string, kinds: LoadedKind[], kind: string, id: string): Backlink[] {
  const out: Backlink[] = []
  for (const { def } of kinds) {
    if (!def) continue
    const fields = Object.entries(def.fields).filter(([, spec]) => spec.type === "link" && spec.kind === kind)
    if (!fields.length) continue
    for (const record of listRecords(root, def.name, kinds).records) {
      for (const [field, spec] of fields) {
        if (linksOf(spec, record.fields[field]).includes(id)) out.push({ id: record.id, kind: def.name, title: record.title, status: record.status, field })
      }
    }
  }
  return out
}

/** What the link fields of these records point at, by id: a list shows a title where the file has an id. */
export function refsOf(root: string, kinds: LoadedKind[], records: Pick<StoredRecord, "kind" | "fields">[]): Record<string, RecordRef> {
  const out = new Map<string, RecordRef>()
  for (const { kind, fields } of records) {
    for (const [name, spec] of Object.entries(kinds.find((k) => k.name === kind)?.def?.fields ?? {})) {
      if (spec.type !== "link") continue
      for (const id of linksOf(spec, fields[name])) {
        if (out.has(id)) continue
        const target = kinds.find((k) => k.name === spec.kind)?.def
        const found = target && RECORD_ID.test(id) && id.startsWith(`${target.prefix}-`) ? getRecord(root, target, id)?.record : undefined
        out.set(id, found ? { id, title: found.title, status: found.status } : { id, missing: true })
      }
    }
  }
  return Object.fromEntries(out)
}

/** Links that point at nothing, for `openflow records check`. */
export function brokenLinks(root: string, kinds: LoadedKind[]): RecordProblem[] {
  const out: RecordProblem[] = []
  for (const { def } of kinds) {
    if (!def) continue
    const fields = Object.entries(def.fields).filter(([, spec]) => spec.type === "link")
    if (!fields.length) continue
    for (const record of listRecords(root, def.name, kinds).records) {
      for (const [field, spec] of fields) {
        for (const id of linksOf(spec, record.fields[field])) {
          // A value that is no id at all is already a problem of the record.
          const problem = spec.type === "link" && RECORD_ID.test(id) ? linkProblem(root, kinds, spec.kind, id) : undefined
          if (problem) out.push({ file: relativeFile(def.name, record.id), kind: def.name, id: record.id, path: `fields.${field}`, message: `broken link: ${problem}`, severity: "error" })
        }
      }
    }
  }
  return out
}
