// The `record` gesture: a person's change, applied by whoever holds .flows/.lock.
import type { Applied } from "../run/gestures.ts"
import type { Gesture } from "../types.ts"
import { loadKinds } from "./kinds.ts"
import { writtenBy } from "./log.ts"
import { RecordError } from "./store.ts"
import { addNote, createRecord, deleteRecord, updateRecord, type Writer } from "./write.ts"

export type RecordGesture = Extract<Gesture, { type: "record" }>

export function applyRecord(root: string, gesture: RecordGesture, now: Date, by = "owner", applied?: string): Applied {
  try {
    const writer: Writer = { root, kinds: loadKinds(root), by, now, gesture: applied }
    const { action, kind, id, base, title, status, fields, body, text } = gesture
    // Read a second time, after a host died: the history says which record it wrote.
    const done = applied === undefined || action === "delete" || !writer.kinds.some((k) => k.name === kind && k.def) ? undefined : writtenBy(root, kind, applied)
    if (done !== undefined) return { ok: true, data: { id: done, kind } }
    const values = { title, status, fields, body }
    if (action === "create") {
      const record = createRecord(writer, kind, values)
      return { ok: true, data: { id: record.id, kind, hash: record.hash } }
    }
    if (id === undefined) throw new RecordError("unknown_record", `${action} needs the id of the record`)
    if (action === "note") return { ok: true, data: { id, kind, hash: addNote(writer, kind, id, text).hash } }
    if (action === "update") return { ok: true, data: { id, kind, hash: updateRecord(writer, kind, id, values, base).hash } }
    if (!deleteRecord(writer, kind, id, base)) throw new RecordError("unknown_record", `no record ${id}`)
    return { ok: true, data: { id, kind, deleted: true } }
  } catch (error) {
    return { ok: false, error: error instanceof RecordError ? error.code : "record_failed", message: (error as Error).message, ...(error instanceof RecordError && error.field ? { field: error.field } : {}) }
  }
}
