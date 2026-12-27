// What a `record` node and the commands do with a pair: join the two, or remember that they are two.
import type { Applied } from "../../run/gestures.ts"
import { loadKinds } from "../kinds.ts"
import { getRecord, kindOfId, RecordError, type StoredRecord } from "../store.ts"
import type { Writer } from "../write.ts"
import { mergeRecords } from "./apply.ts"
import { noteTwo } from "./ignored.ts"

export type Joined = { keep: string; gone: string; merged: boolean; /** One of the two was joined with another record since the question: this pair was never looked at. */ changed?: true; left?: string[] }
export type Told = { keep: string; gone: string; ignored: boolean }

/** Both ids as they are now: a pair answered late may have been joined meanwhile. */
function both(root: string, a: string, b: string): [StoredRecord, StoredRecord] {
  const kinds = loadKinds(root)
  const read = (id: string) => {
    const found = getRecord(root, kindOfId(kinds, id), id)?.record
    if (!found) throw new RecordError("unknown_record", `no record ${id}`)
    return found
  }
  const [x, y] = [read(a), read(b)]
  if (x.kind !== y.kind) throw new RecordError("two_kinds", `${x.id} is a ${x.kind} and ${y.id} a ${y.kind}: two kinds are never the same record`)
  return [x, y]
}

export function joinPair(writer: Writer, keepId: string, goneId: string): Joined {
  // Its file is gone and `keep` is where it leads: done by an earlier answer, or before a crash.
  const [keep, gone] = both(writer.root, keepId, goneId)
  if (keep.id === gone.id) return { keep: keep.id, gone: goneId, merged: false }
  if (keep.id !== keepId || gone.id !== goneId) return { keep: keep.id, gone: gone.id, merged: false, changed: true }
  const { left } = mergeRecords(writer, keep.id, gone.id)
  return { keep: keep.id, gone: gone.id, merged: true, left }
}

export function keepApart(root: string, a: string, b: string, at: Date, by: string): Told {
  const [x, y] = both(root, a, b)
  if (x.id === y.id && a !== b) return { keep: x.id, gone: x.id, ignored: false }
  if (x.id === y.id) throw new RecordError("same_record", `${x.id} is one record: give two ids`)
  noteTwo(root, x, y, at, by)
  return { keep: x.id, gone: y.id, ignored: true }
}

export function applyDistinct(root: string, a: string, b: string, now: Date): Applied {
  try {
    return { ok: true, data: keepApart(root, a, b, now, "owner") }
  } catch (error) {
    return { ok: false, error: error instanceof RecordError ? error.code : "record_failed", message: (error as Error).message }
  }
}
