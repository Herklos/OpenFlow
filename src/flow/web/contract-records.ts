// What the page reads and writes about records (docs/NEXT.md, G). Kinds describe them; the records screen shows them.
import type { FlowRecord, KindDef, Look, Problem, RecordView, RunStatus } from "../types.ts"
import type { TableCell } from "./contract.ts"

export type KindSummary = { name: string; def?: KindDef; valid: boolean; problems: Problem[]; /** Records of the kind, and those whose status is not `done`. */ count: number; open: number }
/** GET /api/flow/kinds */
export type KindsPayload = { kinds: KindSummary[] }

/** A record without its body. */
export type RecordRow = Omit<FlowRecord, "body">
/** Another record, as a link shows it. `missing` when the file is gone. */
export type RecordRef = { id: string; kind: string; title?: string; status?: string; missing?: boolean }
/** GET /api/flow/records?kind=&where=&q= : at most 500 rows, last changed first; `total` counts them all. */
export type RecordsPayload = { records: RecordRow[]; total: number; refs: Record<string, RecordRef>; problems: { file: string; message: string }[] }
/** GET /api/flow/records/:id. `links` are the targets of its link fields; `linked_from` is what points here. */
export type RecordPayload = {
  record: FlowRecord
  kind: KindDef
  links: Record<string, RecordRef>
  linked_from: (RecordRef & { field: string })[]
  /** The runs that wrote it or are about it, newest first, at most 20. */
  runs: { run: string; flow: string; title?: string; status: RunStatus; at: string }[]
}

/** The payload of a screen of type `records`, for every view. */
export type RecordsScreen = {
  type: "records"
  kind: KindDef
  view: RecordView
  /** The field that makes the columns or the branches, `status` when none was asked for. */
  group_by: string
  date_field?: string
  /** Fields to show, in order. */
  columns: string[]
  records: RecordRow[]
  total: number
  /** Targets of link fields, by id. */
  refs: Record<string, RecordRef>
}
export type RecordCell = { head: Look & { title: string }; value: TableCell }
