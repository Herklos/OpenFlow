// Settings every step has.
import { isRaw } from "../model/doc.ts"
import type { Ref } from "../model/available.ts"
import { writes } from "../model/steps.ts"
import { ChoiceSetting, NumberSetting, TextSetting, type Bound } from "./controls"
import { EachSettings } from "./steps/more-settings"

export function CommonSettings({ bound, refs }: { bound: Bound; refs: Ref[] }) {
  // A write is not sent twice without a person saying so.
  const careful = bound.get(["type"]) === "script" || writes(bound.raw)
  const retry = bound.get(["retry"])
  const each = bound.get(["for_each"])
  return (
    <>
      <TextSetting bound={bound} path={["title"]} label="Title" hint="Shown on the graph instead of the id." />
      <TextSetting bound={bound} path={["description"]} label="Description" />
      <NumberSetting bound={bound} path={["retry"]} write={isRaw(retry) ? ["retry", "max"] : ["retry"]} label="Retries" placeholder="0" hint="Extra attempts after a failure." />
      <TextSetting bound={bound} path={["timeout"]} label="Time limit" placeholder="30m" hint="Such as 30s, 5m or 2h." />
      <TextSetting bound={bound} path={isRaw(each) ? ["for_each", "items"] : ["for_each"]} label="Run once per item of" placeholder={refs.find((r) => r.value.startsWith("nodes."))?.value ?? "inputs.files"} hint="An expression that gives a list. Use {{ item }} inside the step." mono />
      {each !== undefined ? <NumberSetting bound={bound} path={["for_each", "max_parallel"]} label="Items at a time" placeholder="4" /> : null}
      {each !== undefined ? <EachSettings bound={bound} /> : null}
      <ChoiceSetting bound={bound} path={["join"]} label="Start when" fallback="all" options={[{ value: "all", label: "Every incoming line has resolved" }, { value: "any", label: "The first incoming line arrives" }]} />
      <ChoiceSetting
        bound={bound}
        path={["on_interrupt"]}
        label="If the host stops while this runs"
        fallback={careful ? "ask" : "rerun"}
        options={[{ value: "rerun", label: "Run it again" }, { value: "ask", label: "Ask a person" }, { value: "fail", label: "Fail the step" }]}
      />
    </>
  )
}
