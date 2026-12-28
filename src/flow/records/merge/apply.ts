// Doing a merge. The caller holds .flows/.lock. The record that goes is removed last, and each step before it can be
// done twice, so that a merge a killed process left half done is run again.
import { statSync, rmSync } from "node:fs"
import type { Applied } from "../../run/gestures.ts"
import type { Json, KindDef } from "../../types.ts"
import { linksOf } from "../fields.ts"
import { loadKinds } from "../kinds.ts"
import { overShares } from "../limits/share.ts"
import { appendLog, changesBetween, logPath, MAX_LOG_BYTES, MAX_NOTE, readLog, type LogEntry } from "../log.ts"
import { getRecord, kindOfId, readRecordFile, recordPath, RecordError } from "../store.ts"
import { addNote, updateRecord, type Writer } from "../write.ts"
import { followed, mergedUnwritable, noteMerged } from "./merged.ts"
import { pair, planOf, type MergePlanPayload, type Pair } from "./plan.ts"

export type Merged = { keep: string; gone: string; links: number; left: string[] }

const size = (path: string) => { try { return statSync(path).size } catch { return 0 } }

const same = (a: LogEntry, b: LogEntry) => a.at === b.at && a.type === b.type && a.by === b.by && a.text === b.text && JSON.stringify(a.changes) === JSON.stringify(b.changes)

/** The history of the one that goes, and what it held that is not kept: `records forget` searches by these. */
function moveHistory(writer: Writer, both: Pair, plan: MergePlanPayload) {
  const { def, keep, gone } = both
  const have = readLog(writer.root, def.name, keep.id).entries
  for (const entry of readLog(writer.root, def.name, gone.id).entries) {
    const moved = { ...entry, from: entry.from ?? gone.id }
    if (entry.type !== "created" && !have.some((one) => same(one, moved))) appendLog(writer.root, def.name, keep.id, moved)
  }
  const stays = Object.fromEntries(plan.fields.map((row) => [row.name, row.stays]))
  const fields = Object.fromEntries(Object.keys(gone.fields).map((name) => [name, stays[name] ?? gone.fields[name]!]))
  const changes = changesBetween(gone, { ...gone, title: keep.title, status: keep.status, fields })
  const body = plan.fields.find((row) => row.name === "body")
  const dropped = body && body.from === "keep" && gone.body && gone.body !== keep.body ? gone.body : ""
  if (dropped && def.personal?.includes("body")) changes.body = [dropped, null]
  const entry: LogEntry = { at: writer.now.toISOString(), by: writer.by, type: "changed", changes, from: gone.id }
  if (Object.keys(changes).length && !have.some((one) => one.from === gone.id && JSON.stringify(one.changes) === JSON.stringify(changes))) appendLog(writer.root, def.name, keep.id, entry)
  if (dropped) addNote(writer, def.name, keep.id, `The text of ${gone.id}, which was not kept:\n\n${dropped}`.slice(0, MAX_NOTE), { run: `merge-${gone.id}`, node: "merge", visit: 1 })
}

function turnLinks(writer: Writer, both: Pair, plan: MergePlanPayload): string[] {
  const { keep, gone } = both
  const left: string[] = []
  for (const { id, kind, field } of plan.links) {
    try {
      const def = kindOfId(writer.kinds, id)
      const record = getRecord(writer.root, def, id)!.record
      const value = record.fields[field]!
      const ids = [...new Set(linksOf(def.fields[field]!, value).map((one) => (one === gone.id ? keep.id : one)))]
      updateRecord(writer, kind, id, { fields: { [field]: (Array.isArray(value) ? ids : ids[0]!) as Json } })
    } catch (error) {
      left.push(`${id} (${field}) could not be changed: ${(error as Error).message}`)
    }
  }
  return left
}

/** With the hash of the plan that was shown, nothing is written when the plan is another by now. */
/** The merged record itself, and the records it takes a share of. */
function sharedTargets(writer: Writer, def: KindDef, id: string): { kind: string; id: string }[] {
  const fields = getRecord(writer.root, def, id)?.record.fields ?? {}
  const linked = Object.values(def.fields).flatMap((spec) => {
    const link = spec.type !== "link" && spec.share_of ? def.fields[spec.share_of.link] : undefined
    const value = spec.type !== "link" && spec.share_of ? fields[spec.share_of.link] : undefined
    return link?.type === "link" && typeof value === "string" ? [{ kind: link.kind, id: value }] : []
  })
  return [{ kind: def.name, id }, ...linked]
}

export function mergeRecords(writer: Writer, keepId: string, goneId: string, expected?: string): Merged {
  const both = pair(writer.root, keepId, goneId)
  const plan = planOf(writer.root, both)
  if (expected !== undefined && plan.plan !== expected) throw new RecordError("plan_changed", `what merging ${goneId} into ${keepId} does has changed since it was shown: look at the plan again, then confirm`)
  const { def } = both
  const unwritable = mergedUnwritable(writer.root)
  if (unwritable) throw new RecordError("unsafe_path", unwritable)
  if (size(logPath(writer.root, def.name, keepId)) + size(logPath(writer.root, def.name, goneId)) > MAX_LOG_BYTES - 1024 * 1024) {
    throw new RecordError("history_full", `the two histories do not fit in one: nothing was merged`)
  }
  // What both took already stays taken.
  writer = { ...writer, over: true }
  // The values first: were one refused, nothing else has happened.
  const fields = Object.fromEntries(plan.fields.filter((r) => !["title", "status", "body"].includes(r.name) && JSON.stringify(r.stays) !== JSON.stringify(r.keep)).map((r) => [r.name, r.stays]))
  const body = plan.fields.find((r) => r.name === "body" && r.from === "gone")?.stays as string | undefined
  updateRecord(writer, def.name, keepId, { fields, ...(body === undefined ? {} : { body }) })
  moveHistory(writer, both, plan)
  const left = turnLinks(writer, both, plan)
  const links = plan.links.length - left.length
  // Two made one may hold more than there is: said, not refused, since both were taken.
  left.push(...overShares(writer.root, writer.kinds, sharedTargets(writer, def, keepId)))
  noteMerged(writer.root, { from: goneId, into: keepId, at: writer.now.toISOString(), by: writer.by, ...(both.gone.source ? { source: both.gone.source } : {}) })
  addNote(writer, def.name, keepId, `${goneId} was merged into this record.`, { run: `merge-${goneId}`, node: "merged", visit: 1 })
  rmSync(logPath(writer.root, def.name, goneId), { force: true })
  rmSync(recordPath(writer.root, def.name, goneId), { force: true })
  return { keep: keepId, gone: goneId, links, left }
}

export function applyMerge(root: string, keep: string, gone: string, now: Date, expected?: string): Applied {
  try {
    const writer: Writer = { root, kinds: loadKinds(root), by: "owner", now }
    // Read a second time, after a host died: it is done.
    const def = kindOfId(writer.kinds, gone)
    const exists = (id: string) => !!readRecordFile(recordPath(root, def.name, id))
    if (keep !== gone && !exists(gone) && followed(root, gone, exists) === keep) return { ok: true, data: { keep, gone, links: 0, left: [] } }
    return { ok: true, data: mergeRecords(writer, keep, gone, expected) as unknown as Json }
  } catch (error) {
    return { ok: false, error: error instanceof RecordError ? error.code : "record_failed", message: (error as Error).message }
  }
}
