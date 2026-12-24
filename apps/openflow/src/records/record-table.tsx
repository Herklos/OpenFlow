import { Link } from "expo-router"
import { DataTable } from "../data/table"
import { valueText } from "../data/format.ts"
import { FieldValue } from "./field-value"
import { fieldSpec, fieldTitle, fieldValue, isLink, linkIds, recordHref, refTitle, statusTitle } from "./model/records.ts"
import type { RecordsData } from "./records-view"

export function RecordTable({ data, limit }: { data: RecordsData; limit?: number }) {
  const { kind, refs } = data
  const names = data.columns.filter((name) => name !== "title" && name !== "status")
  const rows = data.records.slice(0, limit).map((record) => ({
    key: record.id,
    cells: [
      <span className="of-run-cell"><Link href={recordHref(record.id)} className="of-link">{record.title || record.id}</Link><span>{record.id}</span></span>,
      <span>{statusTitle(kind, record.status)}</span>,
      ...names.map((name) => <FieldValue kind={kind} name={name} value={fieldValue(record, name)} refs={refs} compact />),
    ],
    sort: [record.title || record.id, statusTitle(kind, record.status), ...names.map((name) => {
      const value = fieldValue(record, name)
      if (value === null || value === "") return null
      if (isLink(fieldSpec(kind, name))) return linkIds(value).map((id) => refTitle(refs, id)).join(", ")
      if (typeof value === "boolean") return value ? "Yes" : "No"
      return typeof value === "number" || typeof value === "string" ? value : valueText(value)
    })],
  }))
  const columns = [{ title: "Title" }, { title: "Status" }, ...names.map((name) => {
    const spec = fieldSpec(kind, name)
    return { title: fieldTitle(kind, name), look: isLink(spec) ? undefined : spec }
  })]
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <DataTable label={`${kind.title ?? kind.name} table`} columns={columns} rows={rows} />
      </div>
    </div>
  )
}
