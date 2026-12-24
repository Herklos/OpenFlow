// The rarely used settings that only some steps have.
import { Switch } from "../../../ui"
import { isRaw } from "../../model/doc.ts"
import { setField } from "../../model/fields.ts"
import { ListSetting, TextSetting, type Bound } from "../controls"

/** Files to keep, and how long silence is allowed: agents and scripts. */
export function OutputFiles({ bound }: { bound: Bound }) {
  return (
    <>
      <ListSetting bound={bound} path={["artifacts"]} label="Keep files" placeholder="out/*.pdf" hint="Copied into the run when the step succeeds. Separate patterns with commas." />
      <TextSetting bound={bound} path={["idle_timeout"]} label="Stop after silence of" placeholder="10m" hint="No output for this long ends the attempt, and it can be retried." />
    </>
  )
}

/** Settings of a step that runs once per item. */
export function EachSettings({ bound }: { bound: Bound }) {
  const each = bound.get(["for_each"])
  const allowed = isRaw(each) && each.allow_failed === true
  const allow = (on: boolean) => {
    bound.editor.apply((text) => setField(setField(text, bound.target, ["for_each", "on_error"], on ? "continue" : undefined), bound.target, ["for_each", "allow_failed"], on || undefined), "Change what failed items do")
    bound.editor.seal()
  }
  return (
    <>
      <TextSetting bound={bound} path={["for_each", "when"]} label="Only for items where" placeholder="item.open" hint="An expression. The others are skipped." mono />
      <TextSetting bound={bound} path={["for_each", "once"]} label="Handle each only once" placeholder="item.id" hint="An expression that names an item. One finished in an earlier run is left out." mono />
      <div className="of-ed-setting">
        <Switch label="Go on when some items fail" checked={allowed} onChange={allow} />
      </div>
    </>
  )
}
