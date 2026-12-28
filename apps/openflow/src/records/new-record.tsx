import { besideField } from "../forms/at-field.ts"
import { useState } from "react"
import { useRouter } from "expo-router"
import type { Json, KindDef } from "../../../../src/flow/types.ts"
import { useFlow } from "../api/live.tsx"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { untouched } from "../model/inputs.ts"
import { LikeOffer } from "./like-offer"
import { mayDouble } from "./merge/model.ts"
import { createGesture, errorFields, startWith, type Draft, type Errors } from "./model/form.ts"
import { whoIs } from "./model/like.ts"
import { kindWord, recordHref } from "./model/records.ts"
import { RecordForm } from "./record-form"
import { useRecordGesture } from "./use-record-gesture.ts"

function NewForm({ kind, start, onClose }: { kind: KindDef; start?: Record<string, Json>; onClose: () => void }) {
  const router = useRouter()
  const { blocked } = useFlow()
  const send = useRecordGesture()
  const [draft, setDraft] = useState(() => startWith(kind, start))
  const [errors, setErrors] = useState<Errors>({})
  const change = (next: Draft) => { setErrors((last) => untouched(last, errorFields(draft), errorFields(next))); setDraft(next) }
  const [refused, setRefused] = useState("")
  const [busy, setBusy] = useState(false)
  const create = async () => {
    const made = createGesture(kind, draft)
    setErrors(made.errors)
    if (!made.gesture) return
    setBusy(true)
    setRefused("")
    const sent = await send(made.gesture, `Created the ${kindWord(kind.name)}.`)
    setBusy(false)
    if (!sent.ok) return sent.field && Object.hasOwn(errorFields(draft), sent.field) ? setErrors({ [sent.field]: besideField(sent.field, sent.message) }) : setRefused(sent.message)
    onClose()
    if (sent.record) router.push(recordHref(sent.record))
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      <RecordForm kind={kind} draft={draft} errors={errors} refs={{}} onChange={change} />
      {mayDouble(kind) ? <LikeOffer kind={kind.name} who={whoIs(kind.fields, draft.values, draft.title)} /> : null}
      {refused ? <p className="of-rec-error" role="alert">{refused}</p> : null}
      {blocked ? <p className="of-note">{blocked}</p> : null}
      <div className="of-rec-actions">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={Boolean(blocked)} onPress={() => { void create() }}>Create {kindWord(kind.name)}</Button>
      </div>
    </div>
  )
}

export function NewRecord({ kind, start, open, onClose }: { kind: KindDef; /** Values it starts with. */ start?: Record<string, Json>; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={`New ${kindWord(kind.name)}`} testID="new-record" wide>
      <NewForm kind={kind} start={start} onClose={onClose} />
    </Dialog>
  )
}
