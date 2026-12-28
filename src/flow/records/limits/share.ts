// `share_of` on a number field: what the records that link to one record hold in it, together, never passes the number
// that record has. Checked only where a record is written, under the caller's lock.
import type { Json, KindDef, LoadedKind } from "../../types.ts"
import { isEmpty, RECORD_ID } from "../fields.ts"
import { followed } from "../merge/merged.ts"
import { getRecord, listRecords, problemText, readRecordFile, recordPath, relativeFile, type RecordProblem, type StoredRecord } from "../store.ts"

export type Holding = { id: string; status: string; fields: Record<string, Json> }
export type ShareProblem = { code: "out_of_range" | "invalid_record"; message: string; field?: string }
/** The records of one kind as they are now, or as an import will have left them. */
export type Held = { records: Holding[]; unread: string[] }

export function heldBy(root: string, kinds: LoadedKind[], def: KindDef): Held {
  const { records, problems } = listRecords(root, def.name, kinds)
  const read = new Set(records.map((r) => r.id))
  return { records, unread: problems.filter((p) => p.severity === "error" && !(p.id && read.has(p.id))).map(problemText) }
}

const shares = (def: KindDef) => Object.entries(def.fields).flatMap(([name, spec]) =>
  spec.type !== "link" && spec.share_of ? [{ name, ...spec.share_of }] : [])

type Share = ReturnType<typeof shares>[number]

const number = (n: number) => Number(n.toPrecision(15))

/** What a record counts for: nothing when its status is left out. NaN for what is no number. */
function counted(share: Share, record: Holding): number {
  if (share.except?.includes(record.status)) return 0
  const value = record.fields[share.name]
  return isEmpty(value) || value === "" ? 0 : typeof value === "number" ? value : NaN
}

/** The record a link leads to, also through an id that was merged away. */
function targetOf(root: string, kind: string, value: Json | undefined): string | undefined {
  if (typeof value !== "string" || !RECORD_ID.test(value)) return
  return followed(root, value, (one) => !!readRecordFile(recordPath(root, kind, one)))
}

type Sum = { limit: number; others: number } | ShareProblem | undefined

/** What the linked record holds and what the other records take of it. Nothing when it has no number: no limit. */
function sumFor(root: string, kinds: LoadedKind[], def: KindDef, share: Share, target: string, self: string, held: () => Held): Sum {
  const link = def.fields[share.link]!
  const linkedDef = link.type === "link" ? kinds.find((k) => k.name === link.kind)?.def : undefined
  if (!linkedDef || !target.startsWith(`${linkedDef.prefix}-`)) return
  // Within one kind an import may have changed the linked record too.
  const linked = (linkedDef.name === def.name ? held().records.find((r) => r.id === target) : undefined) ?? getRecord(root, linkedDef, target)?.record
  const limit = linked?.fields[share.field]
  if (isEmpty(limit) || limit === "") return
  const broken = (message: string): ShareProblem => ({ code: "invalid_record", message: `${message}, so what is left of ${target} is not known: put it right first (openflow records check). Nothing was written.` })
  if (typeof limit !== "number") return broken(`${relativeFile(linkedDef.name, target)} has ${JSON.stringify(limit)?.slice(0, 40)} in "${share.field}"`)
  const { records, unread } = held()
  if (unread.length) return broken(`a record cannot be read (${unread[0]})`)
  let others = 0
  for (const record of records) {
    if (record.id === self || targetOf(root, linkedDef.name, record.fields[share.link]) !== target) continue
    const value = counted(share, record)
    if (Number.isNaN(value)) return broken(`${relativeFile(def.name, record.id)} has ${JSON.stringify(record.fields[share.name])?.slice(0, 40)} in "${share.name}"`)
    others += value
  }
  return { limit, others: number(others) }
}

/**
 * Why a record cannot be written as `after`. A change that lowers or leaves what it takes of a record is always
 * allowed, also when the total is over already.
 */
export function shareProblem(root: string, kinds: LoadedKind[], def: KindDef, before: Holding | undefined, after: Holding, held?: () => Held): ShareProblem | undefined {
  let read: Held | undefined
  const all = () => (read ??= held ? held() : heldBy(root, kinds, def))
  for (const share of shares(def)) {
    const link = def.fields[share.link]!
    if (link.type !== "link") continue
    const target = targetOf(root, link.kind, after.fields[share.link])
    if (!target) continue
    const asked = counted(share, after)
    const had = before && targetOf(root, link.kind, before.fields[share.link]) === target ? counted(share, before) : 0
    if (!(asked > (Number.isNaN(had) ? 0 : had))) continue
    const sum = sumFor(root, kinds, def, share, target, after.id, all)
    if (!sum) continue
    if ("code" in sum) return sum
    const { limit, others } = sum
    if (number(others + asked) <= limit) continue
    // What it holds already may stay, also when the total is over.
    const most = Math.max(number(limit - others), Number.isNaN(had) ? 0 : had, 0)
    const room = most > 0 ? `at most ${most} fits here` : "nothing is left"
    return { code: "out_of_range", field: share.name, message: `field "${share.name}": ${target} has ${limit} in "${share.field}" and other records take ${others} of it, so ${room}: not ${asked}. Nothing was written.` }
  }
}

/** The shares that are over for these linked records: after a merge, which is never refused for them. */
export function overShares(root: string, kinds: LoadedKind[], targets: { kind: string; id: string }[]): string[] {
  const out: string[] = []
  for (const { def } of kinds) {
    if (!def) continue
    for (const share of shares(def)) {
      const link = def.fields[share.link]!
      for (const { kind, id } of targets) {
        if (link.type !== "link" || link.kind !== kind) continue
        const sum = sumFor(root, kinds, def, share, id, "", () => heldBy(root, kinds, def))
        if (sum && !("code" in sum) && sum.others > sum.limit) out.push(`${id} has ${sum.limit} in "${share.field}", and the records linked to it now take ${sum.others} in "${share.name}": nothing more fits until some give theirs back`)
      }
    }
  }
  return [...new Set(out)]
}

/** The records that others take more of than they hold, for `openflow records check`: a file edited by hand, or a merge. */
export function overShared(root: string, kinds: LoadedKind[]): RecordProblem[] {
  const out: RecordProblem[] = []
  for (const { def } of kinds) for (const share of def ? shares(def) : []) {
    const link = def!.fields[share.link]!
    const linked = link.type === "link" ? kinds.find((k) => k.name === link.kind)?.def : undefined
    if (!linked) continue
    const held = heldBy(root, kinds, def!)
    // One reading of the records for all: a day of bookings is checked against every sitting there ever was.
    const taken = new Map<string, number>()
    for (const record of held.records) {
      const target = targetOf(root, linked.name, record.fields[share.link])
      if (target) taken.set(target, (taken.get(target) ?? 0) + counted(share, record))
    }
    for (const [id, sum] of taken) {
      const limit = getRecord(root, linked, id)?.record.fields[share.field]
      // What is no number is said of the record itself.
      if (typeof limit !== "number" || !(number(sum) > limit)) continue
      out.push({ file: relativeFile(linked.name, id), kind: linked.name, id, path: `fields.${share.field}`, message: `${limit} in "${share.field}", and the ${def!.name} records linked to it take ${number(sum)} in "${share.name}": nothing more fits until some give theirs back`, severity: "warning" })
    }
  }
  return out
}
