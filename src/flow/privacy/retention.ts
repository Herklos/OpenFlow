// `keep_for` on a kind: which records are past it. Nothing here deletes.
import { readLog } from "../records/log.ts"
import { loadKinds } from "../records/kinds.ts"
import { listRecords, type StoredRecord } from "../records/store.ts"
import type { KindDef } from "../types.ts"

export type Due = { id: string; kind: string; title: string; since: string; due: string }

const DAY = 86_400_000

/** The moment `keep_for` counts from, or nothing when this record does not count yet. */
function since(root: string, def: KindDef, record: StoredRecord): string | undefined {
  const after = def.after ?? "updated"
  if (after === "updated") return record.updated_at || record.created_at
  if (after !== "status") {
    const value = record.fields[after]
    return typeof value === "string" ? value : undefined
  }
  if (!def.statuses.find((s) => s.id === record.status)?.done) return
  const changed = readLog(root, def.name, record.id).entries.findLast((e) => e.changes?.status)
  return changed?.at ?? record.updated_at ?? record.created_at
}

export function dueToDelete(root: string, now: Date, kinds = loadKinds(root)): Due[] {
  return kinds.flatMap(({ def }) => {
    if (!def?.keep_for_days) return []
    return listRecords(root, def.name, kinds).records.flatMap((record): Due[] => {
      const from = since(root, def, record)
      const at = from ? Date.parse(from) : Number.NaN
      const due = at + def.keep_for_days! * DAY
      return due <= now.getTime() ? [{ id: record.id, kind: def.name, title: record.title, since: from!, due: new Date(due).toISOString().slice(0, 10) }] : []
    })
  })
}
