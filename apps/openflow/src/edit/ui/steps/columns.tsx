// The columns of a table a person corrects: a name and what its cells hold.
import { Button, Select } from "../../../ui"
import { badColumn, columnRows, columnsFrom, freeColumn, withType, type ColumnRow } from "./columns-model.ts"
import type { Bound } from "../controls"
import { Name } from "../lists"

const TYPES = [{ value: "string", label: "Text" }, { value: "number", label: "Number" }, { value: "date", label: "Date" }, { value: "datetime", label: "Date and time" }, { value: "boolean", label: "Yes or no" }]

export function ColumnsEditor({ bound, path, label }: { bound: Bound; path: string[]; label: string }) {
  const rows = columnRows(bound.get(path))
  const put = (next: ColumnRow[], what: string) => bound.set(path, columnsFrom(next), what)
  const change = (i: number, next: ColumnRow) => rows.map((r, at) => (at === i ? next : r))
  return (
    <div className="of-ed-columns" role="group" aria-label={label}>
      {rows.length ? null : <p className="of-ed-hint">Say which columns the table has.</p>}
      {rows.map((row, i) => (
        <div className="of-ed-pair" key={i}>
          <Name label={`Column ${i + 1}`} value={row.name} check={(name) => badColumn(rows, i, name)} onCommit={(name) => put(change(i, { ...row, name }), "Rename a column")} />
          <Select label={`What column ${i + 1} holds`} value={row.type} options={TYPES} onChange={(type) => put(change(i, withType(row, type)), "Change a column")} />
          <Button kind="quiet" small label={`Remove column ${row.name}`} onPress={() => put(rows.filter((_, at) => at !== i), "Remove a column")}>Remove</Button>
        </div>
      ))}
      <Button small onPress={() => put([...rows, { name: freeColumn(rows), type: "string", raw: "string" }], "Add a column")}>Add a column</Button>
    </div>
  )
}
