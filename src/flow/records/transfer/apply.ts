// The `import` gesture: planned again by whoever holds .flows/.lock, then written through the record functions.
import { writeTogether } from "../../disk/write.ts"
import type { Applied } from "../../run/gestures.ts"
import type { Gesture, Json } from "../../types.ts"
import { loadKinds } from "../kinds.ts"
import { writtenBy } from "../log.ts"
import { RecordError } from "../store.ts"
import { createRecord, updateRecord, type Writer } from "../write.ts"
import { planImport, type PlanRow } from "./plan.ts"

export type ImportGesture = Extract<Gesture, { type: "import" }>
export type Imported = { created: string[]; updated: string[]; unchanged: number; refused: PlanRow[] }

export const refusedRows = (rows: PlanRow[]) => rows.filter((r) => r.action === "refused")

export function applyImport(root: string, gesture: ImportGesture, now: Date, by = "owner", applied?: string): Applied {
  try {
    return writeTogether(() => {
      const writer: Writer = { root, kinds: loadKinds(root), by, now }
      const { kind, key, delimiter } = gesture
      const plan = planImport({ root, kinds: writer.kinds, kind, key, delimiter, rows: gesture.rows })
      const refused = refusedRows(plan)
      const out: Imported = { created: [], updated: [], unchanged: plan.filter((r) => r.action === "same").length, refused }
      if (refused.length && !gesture.skip_invalid) {
        return { ok: false, error: "refused_rows", message: `${refused.length} row(s) are refused, so nothing was written; row ${refused[0]!.row}: ${refused[0]!.message}`, data: out as unknown as Json }
      }
      for (const row of plan) {
        // A row written before the host died is not written again.
        writer.gesture = applied === undefined ? undefined : `${applied}#${row.row}`
        if (writer.gesture !== undefined && writtenBy(root, kind, writer.gesture) !== undefined) continue
        try {
          if (row.action === "create") out.created.push(createRecord(writer, kind, row.values!).id)
          else if (row.action === "update") out.updated.push(updateRecord(writer, kind, row.id!, row.values!).id)
        } catch (error) {
          const done = out.created.length + out.updated.length
          return { ok: false, error: "import_stopped", message: `row ${row.row}: ${(error as Error).message} (${done} record(s) were written before it)`, data: out as unknown as Json }
        }
      }
      return { ok: true, data: out as unknown as Json }
    })
  } catch (error) {
    return { ok: false, error: error instanceof RecordError ? error.code : "import_failed", message: (error as Error).message }
  }
}
