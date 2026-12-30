import { useState } from "react"
import { Link } from "expo-router"
import { DataTable } from "../../data/table"
import { valueText } from "../../data/format.ts"
import { FieldValue } from "../field-value"
import { sheetRows } from "../model/bulk.ts"
import { BulkEdit } from "./bulk-edit"
import { Late } from "../late"
import { fieldSpec, fieldTitle, fieldValue, isLink, isMoney, linkIds, recordHref, refTitle, statusTitle, totalText } from "../model/records.ts"
import type { RecordsData } from "./records-view"

export function RecordTable({ data, limit }: { data: RecordsData; limit?: number }) {
  const { kind, refs } = data
  const names = data.columns.filter((name) => name !== "title" && name !== "status")
  const rows = data.records.slice(0, limit).map((record) => ({
    key: record.id, name: record.title || record.id,
    cells: [
      <span className="of-run-cell"><Link href={recordHref(record.id)} className="of-link">{record.title || record.id}</Link><span>{record.id}</span></span>,
      <span>{statusTitle(kind, record.status)}</span>,
      ...names.map((name) => <><FieldValue kind={kind} name={name} value={fieldValue(record, name)} fields={record.fields} refs={refs} compact /><Late kind={kind} record={record} name={name} /></>),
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
  const [ticked, setTicked] = useState<string[]>([])
  // A filter or another person may take a ticked row away.
  const chosen = data.records.filter((record) => ticked.includes(record.id))
  // A sum of some of the records would be read as the sum of all.
  const whole = data.records.length === data.total && rows.length === data.records.length && rows.length > 1
  const sums = names.map((name) => (whole && isMoney(kind, name) ? totalText(kind, name, data.records) : undefined))
  const sheet = {
    head: sheetRows(kind, names, [], refs)[0] as string[],
    row: (key: string) => sheetRows(kind, names, data.records.filter((record) => record.id === key), refs)[1] ?? [],
  }
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        {limit === undefined ? <BulkEdit data={data} names={names} chosen={chosen} onChosen={setTicked} /> : null}
        <DataTable label={`${kind.title ?? kind.name} table`} columns={columns} rows={rows} sheet={limit === undefined && !chosen.length ? sheet : undefined} chosen={chosen.map((r) => r.id)} onChosen={limit === undefined ? setTicked : undefined} foot={sums.some(Boolean) ? ["Total", null, ...sums] : undefined} />
      </div>
    </div>
  )
}
