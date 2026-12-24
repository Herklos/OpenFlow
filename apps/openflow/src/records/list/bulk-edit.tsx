// With rows ticked in a table: change one field of all of them, or take them to a spreadsheet.
import { useState } from "react"
import type { InputSpec, Json } from "../../../../../src/flow/types.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { asCsv, asTabs } from "../../data/sheet.ts"
import { InputsForm } from "../../forms/inputs-form"
import { plural } from "../../model/format.ts"
import { coerceForm, type FormValues } from "../../model/inputs.ts"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { bulkGestures, sharedFields, sheetRows } from "../model/bulk.ts"
import { orderedStatuses, statusTitle, type RecordRow, type RecordsData } from "../model/records.ts"

type Refused = { id: string; why: string }

function Change({ data, chosen, onDone }: { data: RecordsData; chosen: RecordRow[]; onDone: (refused: Refused[]) => void }) {
  const { kind } = data
  const flow = useFlow()
  const fields = sharedFields(kind)
  const [name, setName] = useState("status")
  const [status, setStatus] = useState(orderedStatuses(kind)[0]?.id ?? "")
  const [values, setValues] = useState<FormValues>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [at, setAt] = useState<number>()
  const spec = fields.find((f) => f.name === name)?.spec
  const specs: Record<string, InputSpec> = spec ? { [name]: spec } : {}
  const save = async () => {
    let value: Json = status
    if (spec) {
      const made = coerceForm(specs, values)
      setErrors(made.errors)
      if (Object.keys(made.errors).length) return
      value = made.inputs[name] ?? null
    }
    const work = bulkGestures(kind, chosen, name, value)
    const refused: Refused[] = []
    // One at a time: each is its own change, and a refused one stops none of the others.
    for (const [i, { record, gesture }] of work.entries()) {
      setAt(i)
      try { await flow.client.gesture(gesture) } catch (problem) {
        const failed = problem as ApiError
        refused.push({ id: record.id, why: failed.code === "conflict" ? "someone changed it meanwhile" : failed.message })
      }
    }
    flow.refresh()
    flow.say(refused.length ? `Changed ${work.length - refused.length} of ${work.length}.` : work.length ? `Changed ${work.length}.` : "They have this value already.")
    onDone(refused)
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      <Field label="Change"><Select value={name} onChange={(next) => { setName(next); setValues({}); setErrors({}) }} options={fields.map((f) => ({ value: f.name, label: f.title }))} /></Field>
      {spec ? <InputsForm key={name} specs={specs} values={values} errors={errors} onChange={setValues} />
        : <Field label="To"><Select value={status} onChange={setStatus} options={orderedStatuses(kind).map((s) => ({ value: s.id, label: statusTitle(kind, s.id) }))} /></Field>}
      {spec && !spec.required ? <p className="of-note">Leave it empty to remove the value.</p> : null}
      {flow.blocked ? <p className="of-note">{flow.blocked}</p> : null}
      <div className="of-rec-actions">
        <Button kind="primary" busy={at !== undefined} disabled={Boolean(flow.blocked)} onPress={() => { void save() }}>Change {chosen.length}</Button>
      </div>
      {at === undefined ? null : <p className="of-note" role="status">{at + 1} of {chosen.length}</p>}
    </div>
  )
}

export function BulkEdit({ data, names, chosen, onChosen }: { data: RecordsData; names: string[]; chosen: RecordRow[]; onChosen: (ids: string[]) => void }) {
  const { say } = useFlow()
  const [open, setOpen] = useState(false)
  const [refused, setRefused] = useState<Refused[]>([])
  const sheet = () => sheetRows(data.kind, names, chosen, data.refs)
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(asTabs(sheet()))).then(() => say("Copied. Paste it in a spreadsheet."), () => say("Could not copy. Save it as a file instead."))
  const saveFile = () => {
    // The mark at the start tells a spreadsheet that the text is UTF-8.
    const url = URL.createObjectURL(new Blob(["\ufeff", asCsv(sheet())], { type: "text/csv" }))
    const link = Object.assign(document.createElement("a"), { href: url, download: `${data.kind.name}.csv` })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (!chosen.length) return null
  return (
    <div className="of-bulk" role="region" aria-label="Selected records">
      <div className="of-actions">
        <b role="status">{plural(chosen.length, "record")} selected</b>
        <Button small kind="primary" onPress={() => { setRefused([]); setOpen(true) }}>Change</Button>
        <Button small onPress={() => { void copy() }}>Copy</Button>
        <Button small onPress={saveFile}>Save as CSV</Button>
        <Button small kind="quiet" onPress={() => { setRefused([]); onChosen([]) }}>Clear</Button>
      </div>
      {refused.length ? <div role="alert"><p>These were not changed and are still selected.</p><ul>{refused.map((r) => <li key={r.id}>{r.id}: {r.why}</li>)}</ul></div> : null}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Change ${plural(chosen.length, "record")}`} testID="bulk-edit">
        <Change data={data} chosen={chosen} onDone={(failed) => { setRefused(failed); setOpen(false); onChosen(failed.map((r) => r.id)) }} />
      </Dialog>
    </div>
  )
}
