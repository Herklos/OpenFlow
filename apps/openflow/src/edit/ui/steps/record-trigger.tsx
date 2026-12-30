// A trigger that starts a run when a record is made, changes, or becomes something.
import type { KindsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { useResource } from "../../../api/use-resource.ts"
import { kindTitle } from "../../../records/model/records.ts"
import { Input, Select } from "../../../ui"
import type { Raw } from "../../model/doc.ts"
import { asText, type Bound } from "../controls"
import { PairsEditor } from "../lists"

/** Kinds to choose from, the chosen one kept when it is not there. */
export function useKinds(chosen: string) {
  const { client } = useFlow()
  const kinds = (useResource<KindsPayload>(client, "/kinds", "").data?.kinds ?? []).flatMap(({ def }) => (def ? [def] : []))
  const options = [{ value: "", label: "Choose a kind" }, ...kinds.map((def) => ({ value: def.name, label: kindTitle(def) })), ...(chosen && !kinds.some((k) => k.name === chosen) ? [{ value: chosen, label: chosen }] : [])]
  return { options, def: kinds.find((k) => k.name === chosen) }
}

const HOW = [{ value: "becomes", label: "It becomes something" }, { value: "created", label: "It is made" }, { value: "changed", label: "It is changed" }]

export function RecordTrigger({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  const kind = asText(trigger.kind)
  const { options, def } = useKinds(kind)
  const how = asText(trigger.on) || (trigger.when === undefined ? "created" : "becomes")
  const first = def?.statuses.at(-1)?.id ?? "approved"
  const at = (key: string) => ["triggers", i, key]
  return (
    <>
      <div className="of-ed-cols">
        <div className="of-ed-labelled"><span>Record</span><Select label="Record" value={kind} options={options} onChange={(v) => bound.set(at("kind"), v)} /></div>
        <div className="of-ed-labelled"><span>Starts when</span><Select label="Starts when" value={how} options={HOW} onChange={(v) => bound.set(at("on"), v)} /></div>
      </div>
      <div className="of-ed-labelled"><span>{how === "becomes" ? "What it becomes" : "Only records where"}</span><Input label={how === "becomes" ? "What it becomes" : "Only records where"} mono placeholder={`record.status == '${first}'`} value={asText(trigger.when)} onChange={(v) => bound.set(at("when"), v || undefined)} /></div>
      <p className="of-ed-hint">{how === "becomes" ? "One run each time a record comes to fit. Records that fit already start nothing." : "Records that are there already start nothing. What this flow changes itself does not start it again."}</p>
      <PairsEditor bound={bound} path={["triggers", i, "inputs"]} title="Inputs it gets" add="Add an input" empty="None. A value can use {{ record.id }} and the fields of the record." base="input" initial="{{ record.id }}" />
    </>
  )
}
