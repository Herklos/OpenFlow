// The settings of one screen, by its type.
import type { ScreenType } from "../../../../src/flow/types.ts"
import { useFlowDefs } from "../api/use-graphs.ts"
import { CheckList } from "../edit/ui/controls"
import { Blocks, BoardColumns, ValueColumns } from "./columns"
import { FiguresForm } from "./figures-form"
import { CommitField, ExprField, NumberField, problemsAt, Rest, SelectField, textAt, TextField, write } from "../edit/file/fields"
import type { Choice } from "./flow-picker"
import { COMMON, FORMATS, idOf, KEYS, listOf, renameScreen, screenName, type Raw } from "./model.ts"
import { RecordsForm } from "./records-form"
import { screenRefs, steps, subflows } from "./refs.ts"
import type { FileEditor } from "../edit/file/use-file-editor.ts"

export function ScreenForm({ editor, index, screen, flows }: { editor: FileEditor; index: number; screen: Raw; flows: Choice[] }) {
  const path = ["screens", index]
  const type = String(screen.type) as ScreenType
  const members = listOf(editor.data.flows)
  const own = listOf(screen.flows)
  const scope = own.length ? own : members
  const defs = useFlowDefs(members)
  const under = useFlowDefs(subflows(members, defs))
  const all = { ...under, ...defs }
  const refs = screenRefs(scope, all)
  const title = (name: string) => flows.find((f) => f.name === name)?.title ?? name
  const flowOptions = (any: string) => [{ value: "", label: any }, ...scope.map((name) => ({ value: name, label: title(name) }))]
  return (
    <div className="of-ed-fields" key={index}>
      <h2>{textAt(editor, [...path, "title"]) || screenName(type)}</h2>
      <Rest editor={editor} path={path} known={[...COMMON, ...(KEYS[type] ?? [])]} />
      {problemsAt(editor, [...path, "type"]).map((p, i) => <p key={i} className="of-ed-error" role="alert">{p.message}</p>)}
      <TextField editor={editor} path={[...path, "title"]} label="Title" placeholder={screenName(type)} />
      <CommitField value={idOf(screen)} label="Name" hint="Used in the address of the screen." problems={problemsAt(editor, [...path, "id"])} onCommit={(next) => { editor.apply((text) => renameScreen(text, index, next), "Rename a screen") }} />

      {type === "graph" ? <SelectField editor={editor} path={[...path, "flow"]} label="Shows" options={flowOptions("All flows and how they call each other")} /> : null}
      {type === "board" ? (
        <>
          <BoardColumns editor={editor} path={[...path, "columns"]} steps={steps(scope, all)} refs={refs} />
          <ValueColumns editor={editor} path={[...path, "card"]} refs={refs} title="On each card" noun="value" empty="Cards show the title, flow, state, step, time and cost." />
        </>
      ) : null}
      {type === "table" ? <ValueColumns editor={editor} path={[...path, "columns"]} refs={refs} title="Columns" noun="column" empty="A table needs at least one column." /> : null}
      {type === "timeline" || type === "metrics" ? <NumberField editor={editor} path={[...path, "days"]} label="Days shown" placeholder={type === "timeline" ? "7" : "30"} /> : null}
      {type === "form" ? (
        <>
          <SelectField editor={editor} path={[...path, "flow"]} label="Starts the flow" options={flowOptions(scope.length > 1 ? "Choose a flow" : "The domain's flow")} />
          <TextField editor={editor} path={[...path, "intro"]} label="Introduction" long />
          <TextField editor={editor} path={[...path, "submit"]} label="Button text" placeholder="Start" />
        </>
      ) : null}
      {type === "documents" ? (
        <>
          <ExprField editor={editor} path={[...path, "value"]} label="What is read" hint="Runs where this is empty are left out." placeholder="nodes.write.output.text" refs={refs} />
          <ExprField editor={editor} path={[...path, "name"]} label="Title of each document" hint="Empty uses the run's title." refs={refs} />
          <SelectField editor={editor} path={[...path, "format"]} label="Shown as" options={[{ value: "", label: "Decided by the value" }, ...FORMATS.map((f) => ({ value: f, label: f }))]} />
        </>
      ) : null}
      {type === "calendar" ? <ExprField editor={editor} path={[...path, "date"]} label="Day of a run" hint="Empty uses the day it was created." placeholder="inputs.due" refs={refs} /> : null}
      {type === "dashboard" ? <Blocks editor={editor} path={[...path, "blocks"]} own={idOf(screen)} /> : null}

      {type === "records" ? <RecordsForm editor={editor} path={path} /> : null}
      {type === "figures" ? <FiguresForm editor={editor} path={path} /> : null}

      {members.length > 1 && type !== "records" && type !== "figures" ? (
        <CheckList label="Only these flows (none means all)" name="flows" options={members} chosen={own} empty="" problems={problemsAt(editor, [...path, "flows"])} onChange={(next) => write(editor, [...path, "flows"], next)} />
      ) : null}
    </div>
  )
}
