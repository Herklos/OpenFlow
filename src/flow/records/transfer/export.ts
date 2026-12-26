// Records as a CSV or JSON file that `records import` reads back without a change.
import { csvLine } from "../../files/csv.ts"
import type { Json, KindDef } from "../../types.ts"
import { personalNames } from "../../privacy/fields.ts"
import type { StoredRecord } from "../store.ts"

/** After the name of a column that holds personal data; an import reads past it. */
export const MARK = " (personal)"

const cell = (value: Json | undefined, type: string): unknown => {
  if (value === undefined || value === null) return ""
  if (type === "link" && Array.isArray(value)) return value.join(", ")
  return type === "json" ? JSON.stringify(value) : value
}

export function exportCsv(def: KindDef, records: StoredRecord[]): string {
  const fields = Object.entries(def.fields)
  const personal = personalNames(def.fields)
  const header = ["id", "title", "status", ...fields.map(([name]) => (personal.includes(name) ? `${name}${MARK}` : name)), "body", "created_at", "updated_at", "updated_by"]
  const rows = records.map((r) => [r.id, r.title, r.status, ...fields.map(([name, spec]) => cell(r.fields[name], spec.type)), r.body, r.created_at, r.updated_at, r.updated_by])
  return [header, ...rows].map((row) => `${csvLine(row, ",")}\n`).join("")
}

export const exportJson = (records: StoredRecord[]): string =>
  `${JSON.stringify(records.map(({ source, broken, hash, fields, id, kind, title, status, ...rest }) => ({ id, kind, title, status, ...fields, ...rest })), null, 2)}\n`
