// The inspector of the flow itself, shown when nothing is selected.
import { Button, Input, Select } from "../../ui"
import { isRaw } from "../model/doc.ts"
import type { Editor } from "../state/use-editor.ts"
import { LongSetting, More, NumberSetting, TextSetting, asText, bind, type Bound } from "./controls"
import { PairsEditor, Problem, SpecEditor } from "./lists"

function Triggers({ bound }: { bound: Bound }) {
  const value = bound.get(["triggers"])
  const list = Array.isArray(value) ? value : []
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <div className="of-ed-head"><h3>Schedule</h3><code aria-hidden="true">triggers</code></div>
      {list.length ? null : <p className="of-ed-hint">Runs only when someone starts it.</p>}
      {list.map((item, i) => {
        const trigger = isRaw(item) ? item : {}
        const remove = <Button kind="quiet" small onPress={() => bound.set(["triggers"], list.filter((_, at) => at !== i), "Remove a schedule")}>Remove</Button>
        // Other kinds of trigger are shown as they are and left as written.
        if (trigger.type !== "schedule") return <div className="of-ed-between" key={i}><p className="of-ed-hint">Starts from a {asText(trigger.type)} trigger. Edit it in the YAML tab.</p>{remove}</div>
        const key = trigger.cron !== undefined ? "cron" : "every"
        const { cron: _cron, every: _every, ...rest } = trigger
        return (
          <div className="of-ed-pair" key={i}>
            <Select label="Kind of schedule" value={key} options={[{ value: "every", label: "Every" }, { value: "cron", label: "Cron" }]} onChange={(v) => bound.set(["triggers", i], { ...rest, ...(v === "cron" ? { cron: "0 9 * * 1" } : { every: "1d" }) })} />
            <Input label="Schedule" mono value={asText(trigger[key])} onChange={(v) => bound.set(["triggers", i, key], v)} />
            {remove}
          </div>
        )
      })}
      <Problem bound={bound} path="triggers" />
      <Button small onPress={() => bound.set(["triggers"], [...list, { type: "schedule", every: "1d" }], "Add a schedule")}>Add a schedule</Button>
    </section>
  )
}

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
        <TextSetting bound={bound} path={["timeout"]} label="Time limit for a run" placeholder="2h" />
        <PairsEditor bound={bound} path={["outputs"]} title="Outputs" add="Add an output" empty="The outputs of the last steps." base="result" initial="run.id" />
        <Triggers bound={bound} />
      </More>
    </div>
  )
}
