// What the domain is: title, description, colour and its flows.
import { Setting } from "../edit/ui/controls"
import { Input } from "../ui/field"
import { Errors, problemsAt, textAt, TextField, write } from "../edit/file/fields"
import { FlowPicker, type Choice } from "./flow-picker"
import { listOf, setFlows } from "./model.ts"
import type { FileEditor } from "../edit/file/use-file-editor.ts"

/** Paths that have a place of their own below. */
const SHOWN = ["title", "description", "color", "flows", "screens"]

export function DomainForm({ editor, flows }: { editor: FileEditor; flows: Choice[] }) {
  const color = textAt(editor, ["color"])
  const flowProblems = problemsAt(editor, ["flows"])
  return (
    <div className="of-ed-fields">
      <h2>Domain</h2>
      <Errors problems={editor.problems.filter((p) => !SHOWN.includes(p.path.split(".")[0]!))} />
      <TextField editor={editor} path={["title"]} label="Title" placeholder={editor.name} />
      <TextField editor={editor} path={["description"]} label="Description" long />
      <Setting label="Colour" hint="A small mark beside the name. A name or #rrggbb." problems={problemsAt(editor, ["color"])} onBlur={editor.seal}>
        <div className="of-colour">
          <input type="color" aria-label="Pick a colour" value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#777777"} onChange={(e) => write(editor, ["color"], e.target.value)} />
          <Input label="Colour" value={color} onChange={(v) => write(editor, ["color"], v)} placeholder="None" mono />
        </div>
      </Setting>
      <section className="of-ed-section">
        <h3>Flows</h3>
        <Errors problems={flowProblems} />
        <FlowPicker flows={flows} chosen={listOf(editor.data.flows)} onChange={(next) => { editor.apply((text) => setFlows(text, next), "Change the flows"); editor.seal() }} />
      </section>
      <Errors problems={editor.problems.filter((p) => p.path === "screens")} />
    </div>
  )
}
