// A trigger that starts a run for each date of the records that repeat.
import type { KindsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { useResource } from "../../../api/use-resource.ts"
import { kindTitle } from "../../../records/model/records.ts"
import { Input, Select } from "../../../ui"
import type { Raw } from "../../model/doc.ts"
import { asText, type Bound } from "../controls"
import { PairsEditor } from "../lists"

export function Occurrence({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  const { client } = useFlow()
  const found = useResource<KindsPayload>(client, "/kinds", "")
  const repeating = (found.data?.kinds ?? []).flatMap(({ def }) => (def?.repeat ? [{ value: def.name, label: kindTitle(def) }] : []))
  const chosen = asText(trigger.kind)
  const options = [{ value: "", label: "Choose a kind" }, ...repeating, ...(chosen && !repeating.some((k) => k.value === chosen) ? [{ value: chosen, label: chosen }] : [])]
  return (
    <>
      <div className="of-ed-cols">
        <div className="of-ed-labelled"><span>For each date of</span><Select label="For each date of" value={chosen} options={options} onChange={(v) => bound.set(["triggers", i, "kind"], v)} /></div>
        <div className="of-ed-labelled"><span>How long before</span><Input label="How long before" mono placeholder="On the day" value={asText(trigger.before)} onChange={(v) => bound.set(["triggers", i, "before"], v || undefined)} /></div>
      </div>
      <p className="of-ed-hint">{found.data && !repeating.length ? "No kind of record repeats yet. In the editor of a kind, turn on: Its date comes back." : "Such as 3d, 2wd for working days, 4wh for working hours, or 12h. Finished records start nothing."}</p>
      <PairsEditor bound={bound} path={["triggers", i, "inputs"]} title="Inputs it gets" add="Add an input" empty="None. A value can use {{ record.id }} and {{ occurrence }}, the date." base="input" initial="{{ record.id }}" />
    </>
  )
}
