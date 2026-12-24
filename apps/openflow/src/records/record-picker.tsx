// One record of a kind, held by a form as its id.
import type { RecordPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { LinkPicker } from "./link-picker"
import "../styles/records/records.css"

export function RecordPicker({ kind, where, inputs, label, value, onChange }: {
  kind: string
  where?: string
  inputs?: string
  label: string
  value: string
  onChange: (id: string) => void
}) {
  const { client } = useFlow()
  // The form knows only the id: the title is read once, and a missing record keeps its id on show.
  const found = useResource<RecordPayload>(client, value ? `/records/${encodeURIComponent(value)}` : null, "")
  const refs = found.data?.record.id === value ? { [value]: { id: value, kind, title: found.data.record.title } } : {}
  return <LinkPicker kind={kind} where={where} inputs={inputs} label={label} value={value ? [value] : []} refs={refs} onChange={(ids) => onChange(ids[0] ?? "")} />
}
