// The inspector of one edge: when it is taken, and how often it may go back.
import type { FlowEdge } from "../../../../../src/flow/types.ts"
import { Button, Input, Menu, Problems, Select } from "../../ui"
import { conditions, references } from "../model/available.ts"
import { setEdge } from "../model/edges.ts"
import { KINDS } from "../model/kinds.ts"
import { insertOnEdge } from "../model/nodes.ts"
import { at } from "../model/problems.ts"
import type { Editor } from "../state/use-editor.ts"
import { RefPicker, Setting } from "./controls"
import type { Actions } from "./node-form"

const WHEN = [
  { value: "success", label: "When it succeeds" },
  { value: "failure", label: "When it fails" },
  { value: "always", label: "Either way" },
  { value: "exhausted", label: "When its loop has run out" },
]

export function EdgeForm({ editor, edge, actions }: { editor: Editor; edge: FlowEdge; actions: Actions }) {
  const model = editor.model!
  const set = (key: "on" | "when" | "label" | "max", value: string | number | undefined) => editor.apply((text) => setEdge(text, edge.id, key, value), `Edit the line from ${edge.from} to ${edge.to}`, `${edge.id}:${key}`)
  const problems = editor.problems.marks[edge.id] ?? []
  const refs = [
    { value: "output", hint: "Output of the step before" },
    ...conditions(model, edge.from).map((c) => ({ value: c.split(" ")[0]!.replace(/^!/, ""), hint: "" })).filter((r, i, all) => r.value.startsWith("output.") && all.findIndex((o) => o.value === r.value) === i),
    ...references(model, edge.from),
  ]
  const insert = (type: (typeof KINDS)[number]["type"]) => {
    let id = ""
    if (editor.apply((text) => { const added = insertOnEdge(text, edge.id, type); id = added.id; return added.source }, "Insert a step")) editor.select({ kind: "node", id })
  }
  return (
    <div className="of-ed-fields" key={edge.id}>
      <header className="of-ed-title">
        <h2>{edge.loop ? "Loop" : "Line"} from {edge.from} to {edge.to}</h2>
        <code>edges</code>
      </header>
      <Problems problems={problems} />
      <Setting label="Taken" name="on" onBlur={editor.seal}>
        <Select value={edge.on} options={WHEN} onChange={(v) => set("on", v)} />
      </Setting>
      <div onBlur={editor.seal}>
        <Setting label="Only if" name="when" hint="An expression. Leave empty to take it every time." problems={at(problems, undefined, "")}>
          <Input mono value={edge.when ?? ""} onChange={(v) => set("when", v)} />
        </Setting>
        {conditions(model, edge.from).length ? (
          <div className="of-ed-chips" aria-label="Suggested conditions">
            {conditions(model, edge.from).map((c) => <button type="button" key={c} aria-pressed={edge.when === c} onClick={() => set("when", edge.when === c ? undefined : c)}>{c}</button>)}
          </div>
        ) : null}
        <RefPicker refs={refs} onPick={(ref) => set("when", edge.when ? `${edge.when} ${ref}` : ref)} />
      </div>
      {edge.loop ? (
        <Setting label="Go back at most" name="loop.max" hint="Times in one run. After that, the run takes the line marked “When its loop has run out”, or fails." onBlur={editor.seal}>
          <Input inputMode="numeric" value={String(edge.loop.max)} onChange={(v) => { if (/^[1-9]\d*$/.test(v)) set("max", Number(v)) }} />
        </Setting>
      ) : null}
      <Setting label="Label" name="label" onBlur={editor.seal}>
        <Input value={edge.label ?? ""} onChange={(v) => set("label", v)} />
      </Setting>
      <div className="of-ed-actions">
        <Menu label="Insert a step here" items={KINDS.map((k) => ({ label: k.name, hint: k.hint, onSelect: () => insert(k.type) }))} />
        <Button onPress={() => editor.select({ kind: "node", id: edge.from })}>Go to {edge.from}</Button>
        <Button kind="danger" onPress={actions.remove}>Delete this line</Button>
      </div>
    </div>
  )
}
