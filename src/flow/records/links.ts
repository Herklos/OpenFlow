// Links between records: the target must exist, and what points at a record is found by looking.
import type { LoadedKind } from "../types.ts"
import { linksOf, RECORD_ID } from "./fields.ts"
import { kindDir, listRecords, readRecordFile, recordPath, relativeFile, type RecordProblem } from "./store.ts"

/** Why `id` cannot be a link to a record of `kind`, or nothing. */
export function linkProblem(root: string, kinds: LoadedKind[], kind: string, id: string): string | undefined {
  const def = kinds.find((k) => k.name === kind)?.def
  if (!def) return `the linked kind "${kind}" is missing or invalid`
  if (!RECORD_ID.test(id) || !id.startsWith(`${def.prefix}-`)) return `${JSON.stringify(id.slice(0, 80))} is not a record of kind "${kind}" (${def.prefix}-<number>)`
  kindDir(root, kind)
  if (!readRecordFile(recordPath(root, kind, id))) return `there is no record ${id}`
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
