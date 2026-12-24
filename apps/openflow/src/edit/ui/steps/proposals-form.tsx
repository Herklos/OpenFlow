// Several attempts at one agent step, and who picks the one that goes on.
import { references } from "../../model/available.ts"
import { isRaw } from "../../model/doc.ts"
import { Switch } from "../../../ui"
import type { Lookups } from "../agent-form"
import { asText, ChoiceSetting, ListSetting, LongSetting, NumberSetting, TextSetting, type Bound } from "../controls"

export function RoleSetting({ bound, lookups, path = ["role"] }: { bound: Bound; lookups: Lookups; path?: string[] }) {
  if (!lookups.roles.length && bound.get(path) === undefined) return null
  return <ChoiceSetting bound={bound} path={path} label="Role" hint="Who the agent is. What this step says itself wins over the role." options={[{ value: "", label: "No role" }, ...lookups.roles.map((r) => ({ value: r.name, label: r.title }))]} />
}

export function ProposalsSetting({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const on = isRaw(bound.get(["proposals"]))
  const pick = asText(bound.get(["proposals", "pick"])) || "judge"
  const refs = references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")
  const turn = (next: boolean) => {
    bound.set(["proposals"], next ? { count: 3, pick: "person" } : undefined, next ? "Ask for several proposals" : "Ask once")
    bound.editor.seal()
  }
  return (
    <section className="of-ed-section">
      <div className="of-ed-head"><h3>Proposals</h3><code aria-hidden="true">proposals</code></div>
      <Switch label="Make several and pick one" checked={on} onChange={turn} />
      {on ? (
        <>
          <NumberSetting bound={bound} path={["proposals", "count"]} label="How many" placeholder="One for each model" hint="From 2 to 8. Each one is paid for." />
          <ListSetting bound={bound} path={["proposals", "models"]} label="Models, in turn" hint="Separate with commas. Empty uses the model of the step for all." />
          <ChoiceSetting bound={bound} path={["proposals", "pick"]} label="Who picks" options={[{ value: "person", label: "A person, without seeing the models" }, { value: "judge", label: "Another agent, without seeing the models" }, { value: "first_valid", label: "The first that passes a check" }]} />
          {pick === "first_valid" ? <LongSetting bound={bound} path={["proposals", "check"]} label="Check" rows={2} mono bare refs={refs} hint="An expression over output, such as len(output.text) < 200." /> : null}
          {pick === "judge" ? (
            <>
              <LongSetting bound={bound} path={["proposals", "judge", "prompt"]} label="What the judge is asked" rows={3} refs={refs} placeholder="Which one is clearest?" />
              <RoleSetting bound={bound} lookups={lookups} path={["proposals", "judge", "role"]} />
              <TextSetting bound={bound} path={["proposals", "judge", "model"]} label="Model of the judge" placeholder="The model of the step" mono />
            </>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
