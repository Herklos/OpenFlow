// The inspector of the flow itself, shown when nothing is selected.
import { Button, Input, Select } from "../../ui"
import { isRaw } from "../model/doc.ts"
import type { Editor } from "../state/use-editor.ts"
import { ChoiceSetting, LongSetting, More, NumberSetting, Setting, TextSetting, asText, bind, type Bound } from "./controls"
import { PairsEditor, SpecEditor } from "./lists"
import { MoneySetting, Triggers } from "./steps/triggers"

/** Every problem, each one a way to the step it is on. */
function AllProblems({ editor }: { editor: Editor }) {
  const rows = [
    ...editor.problems.flow.map((problem) => ({ problem, on: "" })),
    ...Object.entries(editor.problems.marks).flatMap(([on, list]) => list.map((problem) => ({ problem, on }))),
  ]
  // A flow that has no steps yet is not in error: it is waiting for its first one.
  if (!rows.length || !editor.model?.def.nodes.length) return null
  const select = (on: string) => editor.select(on.includes("->") ? { kind: "edge", id: on } : { kind: "node", id: on })
  return (
    <ul className="of-ed-problems" aria-label="Problems">
      {rows.map(({ problem, on }, i) => (
        <li key={i} className={problem.severity}>
          <span>{problem.severity === "error" ? "Error" : "Warning"}{on ? ` on ${on}` : problem.path ? ` at ${problem.path}` : ""}: {problem.message}</span>
          {on ? <Button small onPress={() => select(on)}>Show</Button> : null}
        </li>
      ))}
    </ul>
  )
}

/** Two runs for one customer: the second waits, or is not started. */
function OneAtATime({ bound }: { bound: Bound }) {
  const value = bound.get(["one_at_a_time"])
  const whole = isRaw(value)
  const key = asText(whole ? value.key : value)
  const skip = whole && value.else === "skip"
  const put = (nextKey: string, nextSkip: boolean) => bound.set(["one_at_a_time"], !nextKey ? undefined : nextSkip ? { key: nextKey, else: "skip" } : nextKey)
  return (
    <Setting label="One run at a time for the same" name="one_at_a_time" hint="Such as {{ inputs.customer }}. Runs with another value go on beside it." problems={bound.problems("one_at_a_time")} onBlur={bound.editor.seal}>
      <Input mono value={key} placeholder="{{ inputs.customer }}" onChange={(next) => put(next, skip)} />
      {key ? <Select label="What the next run does" value={skip ? "skip" : "wait"} options={[{ value: "wait", label: "The next one waits" }, { value: "skip", label: "The next one is not started" }]} onChange={(next) => put(key, next === "skip")} /> : null}
    </Setting>
  )
}

const ON_OVER = [{ value: "stop", label: "Is stopped" }, { value: "finish", label: "Ends its work first" }]
const hasCap = (budget: unknown): boolean => isRaw(budget) && [budget.cost_usd, budget.tokens, budget.day_cost_usd].some((v) => v !== undefined)

export function FlowForm({ editor }: { editor: Editor }) {
  const bound = bind(editor, { kind: "flow" }, editor.model?.data ?? {})
  return (
    <div className="of-ed-fields">
      <header className="of-ed-title">
        <h2>About this flow</h2>
        <code>{editor.name}.yaml</code>
      </header>
      <AllProblems editor={editor} />
      <TextSetting bound={bound} path={["title"]} label="Title" />
      <LongSetting bound={bound} path={["description"]} label="Description" rows={2} />
      <SpecEditor bound={bound} name="inputs" title="Inputs" empty="Values asked for when a run starts." add="Add an input" />
      <More>
        <NumberSetting bound={bound} path={["concurrency"]} label="Steps at a time" placeholder="4" />
        <OneAtATime bound={bound} />
        <TextSetting bound={bound} path={["timeout"]} label="Time limit for a run" placeholder="2h" />
        <PairsEditor bound={bound} path={["outputs"]} title="Outputs" add="Add an output" empty="The outputs of the last steps." base="result" initial="run.id" />
        <MoneySetting bound={bound} path={["budget", "cost_usd"]} label="Most to spend in a run (USD)" hint="Over it, the run pauses. Resuming grants as much again." />
        <MoneySetting bound={bound} path={["budget", "day_cost_usd"]} label="Most to spend in a day (USD)" hint="For every run of this flow since midnight. Over it, a run pauses." />
        {hasCap(bound.get(["budget"])) ? <ChoiceSetting bound={bound} path={["budget", "on_over"]} label="An agent at work when a cap is reached" fallback="stop" options={ON_OVER} hint="A stopped agent goes on from where it was when the run is resumed." /> : null}
        <Triggers bound={bound} />
      </More>
    </div>
  )
}
