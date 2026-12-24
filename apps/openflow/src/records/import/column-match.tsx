// Each column of a file with a value from it, and the field it fills.
import type { KindDef } from "../../../../../src/flow/types.ts"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { fieldOptions, keyOptions, type ImportColumn } from "../model/import.ts"

export function ColumnMatch({ kind, columns, keyField, onField, onKey }: { kind: KindDef; columns: ImportColumn[]; keyField?: string; onField: (column: string, field: string | null) => void; onKey: (key: string) => void }) {
  const fields = fieldOptions(kind)
  return (
    <>
      <ul className="of-list of-match">
        {columns.map((column) => (
          <li key={column.name} className={column.field === null ? "out" : undefined}>
            <span className="name">{column.name || "No name"}</span>
            <span className="sample" title={column.sample}>{column.sample || "Empty"}</span>
            <Select label={`Field for ${column.name}`} value={column.field ?? ""} options={fields} onChange={(field) => onField(column.name, field || null)} />
          </li>
        ))}
      </ul>
      <div className="of-match-key">
        <Field label="A row is a record that exists when it has the same" hint={keyField ? "Importing the same file twice then changes records in place of adding them again." : undefined}>
          <Select value={keyField ?? ""} options={keyOptions(kind, columns)} onChange={onKey} />
        </Field>
      </div>
    </>
  )
}
