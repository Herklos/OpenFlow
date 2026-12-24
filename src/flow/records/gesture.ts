// The `record` gesture: a person's change, applied by whoever holds .flows/.lock.
import type { Applied } from "../run/gestures.ts"
import type { Gesture } from "../types.ts"
import { loadKinds } from "./kinds.ts"
import { RecordError } from "./store.ts"
import { addNote, createRecord, deleteRecord, updateRecord, type Writer } from "./write.ts"

export type RecordGesture = Extract<Gesture, { type: "record" }>

export function applyRecord(root: string, gesture: RecordGesture, now: Date, by = "owner"): Applied {
  try {
    const writer: Writer = { root, kinds: loadKinds(root), by, now }
    const { action, kind, id, base, title, status, fields, body, text } = gesture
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
    return { ok: false, error: error instanceof RecordError ? error.code : "record_failed", message: (error as Error).message }
  }
}
