// Settings every step has.
import { isRaw } from "../model/doc.ts"
import type { Ref } from "../model/available.ts"
import { ChoiceSetting, NumberSetting, TextSetting, asText, type Bound } from "./controls"

export function CommonSettings({ bound, refs }: { bound: Bound; refs: Ref[] }) {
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
      <ChoiceSetting bound={bound} path={["join"]} label="Start when" fallback="all" options={[{ value: "all", label: "Every incoming line has resolved" }, { value: "any", label: "The first incoming line arrives" }]} />
      <ChoiceSetting
        bound={bound}
        path={["on_interrupt"]}
        label="If the host stops while this runs"
        fallback={asText(bound.get(["type"])) === "script" ? "ask" : "rerun"}
        options={[{ value: "rerun", label: "Run it again" }, { value: "ask", label: "Ask a person" }, { value: "fail", label: "Fail the step" }]}
      />
    </>
  )
}
