// Scripts, people, subflows, values and waits.
import { useState } from "react"
import { Segmented } from "../../ui"
import { references } from "../model/available.ts"
import { isRaw } from "../model/doc.ts"
import { setField } from "../model/fields.ts"
import { useSubflow } from "../state/use-lookups.ts"
import { Prompt, Workspace, type Lookups } from "./agent-form"
import { CommonSettings } from "./common-settings"
import { CheckList, ChoiceSetting, ListSetting, LongSetting, More, SwitchSetting, TextSetting, asText, type Bound } from "./controls"
import { ChoicesEditor, PairsEditor, ShapeEditor, SpecEditor } from "./lists"
import { OutputFiles } from "./steps/more-settings"

const refsOf = (bound: Bound) => references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")

export function ScriptForm({ bound }: { bound: Bound }) {
  const refs = refsOf(bound)
  const [mode, setMode] = useState(bound.get(["file"]) !== undefined ? "file" : "run")
  const json = bound.get(["output_as"]) === "json" || bound.get(["output"]) !== undefined
  // Typing in one source removes the other, so a script never has both.
  const only = (keep: "run" | "file"): Bound => ({
    ...bound,
    set: (path, value) => {
      bound.editor.apply((text) => setField(setField(text, bound.target, [keep === "run" ? "file" : "run"], undefined), bound.target, path, value), "Edit the script", `${keep}:${bound.target.kind === "node" ? bound.target.id : ""}`)
    },
  })
  return (
    <>
      <Segmented label="Script source" value={mode} onChange={setMode} options={[{ value: "run", label: "Command" }, { value: "file", label: "Script file" }]} />
      {mode === "run"
        ? <LongSetting bound={only("run")} path={["run"]} label="Command" mono rows={5} refs={refs} hint="Write {{ values }} bare: they are quoted for the shell." />
        : <TextSetting bound={only("file")} path={["file"]} label="Script file" hint="A file under .flows/scripts/." placeholder="check.sh" mono />}
      <ChoiceSetting bound={bound} path={["output_as"]} label="Read what it prints as" fallback={bound.get(["output"]) !== undefined ? "json" : "text"} options={[{ value: "text", label: "Text" }, { value: "json", label: "JSON" }]} />
      {json ? <ShapeEditor bound={bound} path={["output"]} title="Fields of the JSON" /> : null}
      <Workspace bound={bound} own={false} />
      <SwitchSetting bound={bound} path={["sandbox"]} label="Run in the sandbox" fallback hint="Turn off for scripts that need credentials or write under .flows/." />
      <More>
        <CommonSettings bound={bound} refs={refs} />
        <OutputFiles bound={bound} />
        <PairsEditor bound={bound} path={["env"]} title="Environment variables" add="Add a variable" empty="None." base="NAME" />
        <LongSetting bound={bound} path={["stdin"]} label="Standard input" rows={3} mono refs={refs} />
        <ListSetting bound={bound} path={["args"]} label="Arguments" />
        <TextSetting bound={bound} path={["shell"]} label="Shell" placeholder="sh" mono />
        <TextSetting bound={bound} path={["cwd"]} label="Folder to run in" mono />
      </More>
    </>
  )
}

function choicesOf(bound: Bound): { id: string; label: string }[] {
  const node = bound.editor.model!.def.nodes.find((n) => bound.target.kind === "node" && n.id === bound.target.id)
  return node?.type === "human" ? node.options : []
}

export function HumanForm({ bound }: { bound: Bound }) {
  const asks = bound.get(["fields"])
  const fields = isRaw(asks) ? Object.keys(asks) : []
  const refs = refsOf(bound)
  return (
    <>
      <Prompt bound={bound} label="Question" refs={refs} />
      <ChoicesEditor bound={bound} />
      <ListSetting bound={bound} path={["show"]} label="Files to look at" placeholder="{{ inputs.photo }}" hint="Shown beside the question: paths in the project, or files of an earlier step such as {{ nodes.scan.artifacts }}. Separate with commas." />
      <SpecEditor bound={bound} name="fields" title="Also ask for" empty="The person can always add a note." add="Add a field to fill in" />
      {fields.length ? <ListSetting bound={bound} path={["uncertain"]} label="Fields to check first" placeholder="{{ nodes.read.output.uncertain }}" hint="Marked in the form as maybe read wrong: names of the fields above, or the list an agent gives. Separate with commas." /> : null}
      <TextSetting bound={bound} path={["assignee"]} label="Who is asked" placeholder="Ana" hint="A name, shown with the question and sent in notifications." />
      <TextSetting bound={bound} path={["due"]} label="Due" placeholder="2d" hint="Such as 2d or 4h, or a value that gives a date." />
      <More>
        <TextSetting bound={bound} path={["remind"]} label="Remind" placeholder="1d" hint="Such as 1d, or a value that gives a date." />
        <ChoiceSetting bound={bound} path={["on_due"]} label="When the time is up" options={[{ value: "", label: "Keep waiting and show it as late" }, ...choicesOf(bound).map((c) => ({ value: c.id, label: `Choose “${c.label}”` }))]} />
        <CommonSettings bound={bound} refs={refs} />
      </More>
    </>
  )
}

export function SubflowForm({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const refs = refsOf(bound)
  const name = asText(bound.get(["flow"]))
  const target = useSubflow(lookups.flows.some((f) => f.name === name) ? name : "")
  const written = bound.get(["inputs"])
  const extra = isRaw(written) && target ? Object.keys(written).filter((k) => !Object.hasOwn(target.inputs, k)) : []
  return (
    <>
      <ChoiceSetting bound={bound} path={["flow"]} label="Flow to run" options={[{ value: "", label: "Choose a flow" }, ...lookups.flows.filter((f) => f.name !== bound.editor.name).map((f) => ({ value: f.name, label: f.title ? `${f.title} (${f.name})` : f.name }))]} />
      {target && !extra.length ? Object.entries(target.inputs).map(([key, spec]) => (
        <TextSetting key={key} bound={bound} path={["inputs", key]} label={spec.required ? `${key} (required)` : key} hint={spec.description} placeholder={spec.default === undefined ? refs[0]?.value && `{{ ${refs[0].value} }}` : asText(spec.default)} />
      )) : <PairsEditor bound={bound} path={["inputs"]} title="Inputs it gets" add="Add an input" empty="None." base="input" />}
      <More><CommonSettings bound={bound} refs={refs} /></More>
    </>
  )
}

export function SetForm({ bound }: { bound: Bound }) {
  const values = bound.get(["values"])
  const saved = bound.get(["save"])
  return (
    <>
      <PairsEditor bound={bound} path={["values"]} title="Values" add="Add a value" empty="Add at least one." />
      <More>
        <CheckList label="Keep for later runs" name="save" options={isRaw(values) ? Object.keys(values) : []} chosen={Array.isArray(saved) ? saved.map(String) : []} empty="Add a value first." problems={bound.problems("save")} onChange={(next) => bound.set(["save"], next, "Change what is kept")} />
        <CommonSettings bound={bound} refs={refsOf(bound)} />
      </More>
    </>
  )
}

export function WaitForm({ bound }: { bound: Bound }) {
  const [mode, setMode] = useState(bound.get(["until"]) !== undefined ? "until" : "duration")
  // As with a script's source: typing in one removes the other.
  const only = (keep: "duration" | "until"): Bound => ({
    ...bound,
    set: (path, value) => {
      bound.editor.apply((text) => setField(setField(text, bound.target, [keep === "until" ? "duration" : "until"], undefined), bound.target, path, value), "Edit the wait", `${keep}:${bound.target.kind === "node" ? bound.target.id : ""}`)
    },
  })
  return (
    <>
      <Segmented label="Wait" value={mode} onChange={setMode} options={[{ value: "duration", label: "For a time" }, { value: "until", label: "Until a date" }]} />
      {mode === "duration"
        ? <TextSetting bound={only("duration")} path={["duration"]} label="How long" hint="Such as 30s, 5m, 2h or 1d." placeholder="5m" />
        : <LongSetting bound={only("until")} path={["until"]} label="Until" rows={2} mono refs={refsOf(bound)} hint="A date such as 2027-01-31, with a time if needed, or a value that gives one. A past date goes on at once." />}
      <More><CommonSettings bound={bound} refs={refsOf(bound)} /></More>
    </>
  )
}
