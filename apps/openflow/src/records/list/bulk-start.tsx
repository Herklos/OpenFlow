// With rows ticked in a table: one run of a flow for each of them.
import { useState } from "react"
import type { FlowPayload, KindFlowsPayload } from "../../../../../src/flow/web/contract.ts"
import type { FlowDef } from "../../../../../src/flow/types.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { InputsForm } from "../../forms/inputs-form"
import { plural } from "../../model/format.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../../model/inputs.ts"
import { Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { leftOut, sharedInputs, type Refused } from "../model/bulk.ts"
import type { RecordRow } from "../model/records.ts"

type Picked = KindFlowsPayload["flows"][number]
type Props = { chosen: RecordRow[]; onDone: (refused: Refused[]) => void }

function Form({ def, picked, atOnce, chosen, onDone }: Props & { def: FlowDef; picked: Picked; atOnce: number }) {
  const flow = useFlow()
  const specs = sharedInputs(def.inputs, picked.input)
  const [values, setValues] = useState<FormValues>(() => initialForm(specs))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [at, setAt] = useState<number>()
  const out = leftOut(chosen, picked.takes)
  const count = picked.takes.length
  const start = async () => {
    const made = coerceForm(specs, values)
    setErrors(made.errors)
    if (Object.keys(made.errors).length || at !== undefined) return
    const refused: Refused[] = []
    for (const [i, id] of picked.takes.entries()) {
      setAt(i)
      try { await flow.client.gesture({ type: "start", flow: def.name, inputs: { ...made.inputs, [picked.input]: id }, trigger: "manual" }) } catch (problem) {
        refused.push({ id, why: (problem as ApiError).message })
      }
    }
    flow.refresh()
    flow.say(refused.length ? `Started ${count - refused.length} of ${plural(count, "run")}.` : `Started ${plural(count, "run")}.`)
    onDone(refused)
  }
  return (
    <>
      {def.description ? <p className="of-note">{def.description}</p> : null}
      {Object.keys(specs).length ? <InputsForm specs={specs} values={values} errors={errors} onChange={(next) => { setErrors((last) => untouched(last, values, next)); setValues(next) }} /> : null}
      <p>{count === 1 ? `One run starts, for ${picked.takes[0]}.` : `${count} runs start, one for each record.`}{count > atOnce ? ` At most ${atOnce} go at a time, and the others wait.` : ""}</p>
      {out.length ? <p className="of-note">Left out, because this flow does not take {out.length === 1 ? "it" : "them"} as {out.length === 1 ? "it is" : "they are"} now: {out.join(", ")}.</p> : null}
      {flow.blocked ? <p className="of-note">{flow.blocked}</p> : null}
      <div className="of-rec-actions"><Button kind="primary" busy={at !== undefined} disabled={Boolean(flow.blocked)} onPress={() => { void start() }}>Start {plural(count, "run")}</Button></div>
      {at === undefined ? null : <p className="of-note" role="status">{at + 1} of {count}</p>}
    </>
  )
}

export function BulkStart({ kind, ...props }: Props & { kind: string }) {
  const { client } = useFlow()
  const found = useResource<KindFlowsPayload>(client, `/kinds/${encodeURIComponent(kind)}/flows?ids=${props.chosen.map((r) => r.id).join(",")}`, "")
  const [name, setName] = useState("")
  const flows = found.data?.flows ?? []
  const picked = flows.find((f) => f.name === name) ?? flows[0]
  const flow = useResource<FlowPayload>(client, picked ? `/flows/${encodeURIComponent(picked.name)}` : null, "")
  const def = flow.data?.flow.def
  const error = found.error ?? flow.error
  if (error) return <LoadError error={error} />
  if (!found.data) return <Loading />
  if (!picked) return <p>No flow takes these records as they are now. A flow takes a record when one of its inputs asks for one of this kind.</p>
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      <Field label="Flow"><Select value={picked.name} onChange={setName} options={flows.map((f) => ({ value: f.name, label: f.title ?? f.name }))} /></Field>
      {def && def.name === picked.name ? <Form key={def.name} {...props} def={def} picked={picked} atOnce={found.data.at_once} /> : <Loading />}
    </div>
  )
}
