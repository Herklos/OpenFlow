// Records from a file: which column is which field, and what would happen to each row. Pure.
import type { Json, KindDef, Look } from "../../../../../src/flow/types.ts"
import type { SelectOption } from "../../ui/select"
import type { PlanRow, RecordImportPayload } from "../../../../../src/flow/web/contract.ts"
import { plural } from "../../model/format.ts"
import { valueText } from "../../data/format.ts"
import { fieldSpec, fieldTitle, statusTitle } from "./records.ts"

export type ImportColumn = { name: string; /** The first value in it. */ sample?: string; field: string | null }
export type ImportAction = "create" | "change" | "same" | "refuse"
export type ImportRow = { line: number; action: ImportAction; id?: string; title: string; changes?: Record<string, [before: Json, after: Json]>; problems?: string[] }
export type ImportAsk = { kind: string; text: string; map?: Record<string, string | null>; key?: string; write: boolean }
export type ImportAnswer = { columns: ImportColumn[]; key?: string; rows: ImportRow[]; counts: Record<ImportAction, number>; written: boolean; /** Sent to the host, which had not answered yet. */ queued?: boolean }

export const mapOf = (columns: ImportColumn[]): Record<string, string | null> => Object.fromEntries(columns.map((column) => [column.name, column.field]))

/** One field takes one column: giving it to another takes it away from the first. */
export function assign(columns: ImportColumn[], name: string, field: string | null): ImportColumn[] {
  return columns.map((column) => (column.name === name ? { ...column, field } : field !== null && column.field === field ? { ...column, field: null } : column))
}

export function fieldOptions(kind: KindDef): SelectOption[] {
  const own = [{ value: "title", label: "Title" }, { value: "status", label: "Status" }, { value: "id", label: "Id" }, { value: "body", label: "Text under the fields" }]
  const fields = Object.keys(kind.fields).map((name) => ({ value: name, label: fieldTitle(kind, name) }))
  return [{ value: "", label: "Leave out" }, ...own.filter((o) => !Object.hasOwn(kind.fields, o.value)), ...fields]
}

/** What can tell that a row is a record that exists: a field that has a column. */
export const keyOptions = (kind: KindDef, columns: ImportColumn[]): SelectOption[] =>
  [{ value: "", label: "Nothing, every row is new" }, ...fieldOptions(kind).filter((option) => option.value && columns.some((column) => column.field === option.value))]

const ACTION: Record<PlanRow["action"], ImportAction> = { create: "create", update: "change", same: "same", refused: "refuse" }

/** The server's plan, or what came of it, as this page shows it. */
export function fromPlan(plan: RecordImportPayload, key: string | undefined): ImportAnswer {
  const rows = plan.rows.map((row): ImportRow => ({
    line: row.row, action: ACTION[row.action], id: row.id, title: row.title ?? "",
    changes: row.changes && Object.fromEntries(row.changes.map(({ field, from, to }) => [field, [from, to]])),
    problems: row.message ? [row.message] : undefined,
  }))
  const counts: Record<ImportAction, number> = { create: 0, change: 0, same: 0, refuse: 0 }
  for (const row of rows) counts[row.action]++
  return { columns: plan.columns.map(({ column, sample, field }) => ({ name: column, sample, field })), key, rows, counts, written: Boolean(plan.done || plan.queued), queued: plan.queued }
}

const WORDS: Record<ImportAction, { one: string; future: string; past: string }> = {
  refuse: { one: "Refused", future: "refused", past: "refused" },
  create: { one: "New", future: "to create", past: "created" },
  change: { one: "Changed", future: "to change", past: "changed" },
  same: { one: "No change", future: "unchanged", past: "unchanged" },
}
/** What needs a look comes first. */
export const ACTIONS: ImportAction[] = ["refuse", "create", "change", "same"]
export const actionWord = (action: ImportAction): string => WORDS[action].one

/** "12 to create, 3 to change, 1 refused". */
export function countsText(counts: Record<ImportAction, number>, written = false): string {
  const said = (["create", "change", "same", "refuse"] as const).filter((action) => counts[action]).map((action) => `${counts[action]} ${written ? WORDS[action].past : WORDS[action].future}`)
  return said.length ? said.join(", ") : "No rows"
}

export const writeLabel = (kind: KindDef, counts: Record<ImportAction, number>): string => {
  const many = counts.create + counts.change
  return many ? `Import ${plural(many, "record")}` : `Nothing to import`
}

/** What changes in a record, or why a row is refused, in one line. */
export function rowText(kind: KindDef, row: ImportRow): string {
  if (row.problems?.length) return row.problems.join(". ")
  return Object.entries(row.changes ?? {}).map(([name, [before, after]]) => {
    const say = (value: Json) => (value === null || value === "" ? "nothing" : name === "status" ? statusTitle(kind, String(value)) : valueText(value, fieldSpec(kind, name) as Look | undefined))
    return row.action === "create" ? `${fieldTitle(kind, name)}: ${say(after)}` : `${fieldTitle(kind, name)}: ${say(before)} becomes ${say(after)}`
  }).join("; ")
}

/** Text of a file that a spreadsheet saved: UTF-8, or the older Western encoding. A workbook is not text. */
export function readText(bytes: Uint8Array): { text: string } | { error: string } {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { error: "This is a workbook. Save the sheet as CSV and choose that file." }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) }
  } catch {
    if (bytes.includes(0)) return { error: "This is not a text file. Choose a CSV file." }
    return { text: new TextDecoder("windows-1252").decode(bytes) }
  }
}
