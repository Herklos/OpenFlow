import { useEffect, useRef, useState } from "react"
import { useRouter } from "expo-router"
import type { FlowDef } from "../../../../src/flow/types.ts"
import type { FlowPayload, FlowsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useResource } from "../api/use-resource.ts"
import { costOf, costSentence, durationOf, durationSentence } from "../data/cost.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../model/inputs.ts"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Row } from "../ui/row"
import { Text } from "../ui/text"
import { atField } from "./at-field.ts"
import { InputsForm } from "./inputs-form"

function RunForm({ def, given, onClose }: { def: FlowDef; given?: FormValues; onClose: () => void }) {
  const router = useRouter()
  const { blocked, client } = useFlow()
  const listed = useResource<FlowsPayload>(client, "/flows", "").data?.flows.find((f) => f.name === def.name)
  const cost = costOf(listed)
  const took = durationOf(listed)
  const [values, setValues] = useState<FormValues>(() => ({ ...initialForm(def.inputs), ...given }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const change = (next: FormValues) => { setErrors((last) => untouched(last, values, next)); setValues(next) }
  const { send, busy, error } = useGesture()
  const start = async () => {
    const result = coerceForm(def.inputs, values)
    setErrors(result.errors)
    if (Object.keys(result.errors).length) return
    const sent = await send({ type: "start", flow: def.name, inputs: result.inputs, trigger: "manual" }, `Started ${def.name}.`, atField(def.inputs, setErrors))
    if (!sent) return
    onClose()
    if (sent.run) router.push(`/run?id=${encodeURIComponent(sent.run)}`)
  }
  return (
    <div className="of-stack" style={{ gap: 16 }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.repeat && !blocked && !busy) void start() }}>
      {Object.keys(def.inputs).length ? <InputsForm autoFocus specs={def.inputs} values={values} errors={errors} onChange={change} /> : <Text tone="ink2">This flow takes no inputs.</Text>}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      {cost ? <Text size={13} tone="ink2">{costSentence(cost)}</Text> : null}
      {took ? <Text size={13} tone="ink2">{durationSentence(took)}</Text> : null}
      {blocked ? <Text size={13} tone="ink2">{blocked}</Text> : null}
      <Row justify="end">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy === "start"} disabled={Boolean(blocked)} onPress={() => { void start() }}>Start run</Button>
      </Row>
    </div>
  )
}

function Start({ def, onClose, onFail }: { def: FlowDef; onClose: () => void; onFail: () => void }) {
  const router = useRouter()
  const { say } = useFlow()
  const { send, error } = useGesture()
  const once = useRef(false)
  useEffect(() => {
    if (once.current) return
    once.current = true
    void send({ type: "start", flow: def.name, inputs: {}, trigger: "manual" }, `Started ${def.name}.`).then((sent) => {
      if (!sent) return
      onClose()
      if (sent.run) router.push(`/run?id=${encodeURIComponent(sent.run)}`)
    })
  }, [])
  useEffect(() => {
    if (!error) return
    say(`Could not start ${def.name}. ${error}`)
    onFail()
  }, [error])
  return null
}

export function RunDialog({ name, given, onClose }: { name: string; given?: FormValues; onClose: () => void }) {
  const flow = useFlow()
  const found = useResource<FlowPayload>(flow.client, name ? `/flows/${encodeURIComponent(name)}` : null, "")
  const def = found.data?.flow.def
  // Without inputs there is nothing to ask: the run starts, and the dialog appears only if it could not.
  const direct = Boolean(def) && !Object.keys(def!.inputs).length && !flow.blocked
  const [failed, setFailed] = useState(false)
  if (name && !failed && !found.error && (found.loading && !def)) return null
  if (name && def && direct && !failed) return <Start def={def} onClose={onClose} onFail={() => setFailed(true)} />
  return (
    <Dialog open={Boolean(name)} onClose={onClose} title={`Run ${def?.title ?? name}`} testID="run-dialog">
      {found.error ? <LoadError error={found.error} /> : def ? <RunForm def={def} given={given} onClose={onClose} /> : found.loading ? <Loading /> : <Text tone="ink2">Fix the problems in this flow before running it.</Text>}
    </Dialog>
  )
}
