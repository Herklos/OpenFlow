// The inspector of one step.
import { useEffect, useRef, useState } from "react"
import { Button, Field, Input, Problems, Select } from "../../ui"
import type { Entry } from "../model/graph.ts"
import { kindOf } from "../model/kinds.ts"
import { renameError, renameNode } from "../model/nodes.ts"
import type { Editor } from "../state/use-editor.ts"
import { AgentForm, ChatForm, type Lookups } from "./agent-form"
import { bind } from "./controls"
import { HumanForm, ScriptForm, SetForm, SubflowForm } from "./step-forms"
import { WaitForm } from "./wait-form"
import { FileForm, SearchForm } from "./steps/data-forms"
import { RecordForm } from "./steps/record-form"
import { HttpForm, ToolForm } from "./steps/service-forms"

export type Actions = { remove: () => void; connect: (from: string, to: string) => void; addAfter: (node: string) => void; insert: (edge: string) => void }

function IdField({ editor, id, naming, onNamed }: { editor: Editor; id: string; naming?: boolean; onNamed?: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!naming) return
    const input = box.current?.querySelector("input")
    input?.focus()
    input?.select()
    onNamed?.()
  }, [naming])
  const problem = text !== null && text !== id ? renameError(editor.text, id, text) : ""
  const commit = () => {
    if (text && text !== id && !problem && editor.apply((source) => renameNode(source, id, text), `Rename ${id}`)) {
      editor.select({ kind: "node", id: text })
      // Files are not rewritten: say so when one may still use the old name.
      if (editor.model!.nodes.some((n) => ["prompt_file", "system_file", "file"].some((k) => n.effective[k] !== undefined))) editor.say(`Renamed. Check prompt and script files for “${id}”.`)
    }
    setText(null)
  }
  return (
    <div ref={box} onBlur={commit}>
      <Field label="Name used in references" error={problem || undefined}>
        <Input mono value={text ?? id} onChange={setText} onEnter={commit} />
      </Field>
    </div>
  )
}

function Connections({ editor, id, actions }: { editor: Editor; id: string; actions: Actions }) {
  const model = editor.model!
  const edges = model.def.edges.filter((e) => e.from === id || e.to === id)
  const [to, setTo] = useState("")
  return (
    <section className="of-ed-section">
      <div className="of-ed-head"><h3>Connections</h3><code aria-hidden="true">edges</code></div>
      {edges.length ? (
        <ul className="of-ed-links">
          {edges.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => editor.select({ kind: "edge", id: e.id })}>
                {e.from === id ? `Then ${e.to}` : `After ${e.from}`}
                <span>{e.loop ? `loop, at most ${e.loop.max}` : e.on !== "success" ? `on ${e.on}` : e.when ? "with a condition" : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="of-ed-hint">Not connected yet, so it starts with the run.</p>}
      <div className="of-ed-connect">
        <Select label={`Connect ${id} to`} value={to} onChange={setTo} options={[{ value: "", label: "Connect to a step" }, ...model.nodes.map((n) => ({ value: n.id, label: n.id === id ? `${n.id} (itself, a loop)` : n.id }))]} />
        <Button disabled={!to} onPress={() => { actions.connect(id, to); setTo("") }}>Connect</Button>
      </div>
      <Button small onPress={() => actions.addAfter(id)}>Add a step after this one</Button>
    </section>
  )
}

export function NodeForm({ editor, entry, lookups, actions, naming, onNamed }: { editor: Editor; entry: Entry; lookups: Lookups; actions: Actions; naming?: boolean; onNamed?: () => void }) {
  const bound = bind(editor, { kind: "node", id: entry.id }, entry.effective)
  const type = String(entry.effective.type)
  const kind = kindOf(type)
  return (
    <div className="of-ed-fields" key={entry.id}>
      <header className="of-ed-title">
        <h2>{kind?.name ?? "Unknown step"}</h2>
        <code>{`type: ${type}`}</code>
      </header>
      <Problems problems={editor.problems.marks[entry.id] ?? []} />
      <IdField editor={editor} id={entry.id} naming={naming} onNamed={onNamed} />
      {type === "agent" ? <AgentForm bound={bound} lookups={lookups} />
        : type === "chat" ? <ChatForm bound={bound} lookups={lookups} />
        : type === "file" ? <FileForm bound={bound} />
        : type === "search" ? <SearchForm bound={bound} lookups={lookups} />
        : type === "script" ? <ScriptForm bound={bound} lookups={lookups} />
        : type === "human" ? <HumanForm bound={bound} />
        : type === "flow" ? <SubflowForm bound={bound} lookups={lookups} />
        : type === "set" ? <SetForm bound={bound} />
        : type === "wait" ? <WaitForm bound={bound} />
        : type === "http" ? <HttpForm bound={bound} />
        : type === "tool" ? <ToolForm bound={bound} />
        : type === "record" ? <RecordForm bound={bound} />
        : <p className="of-ed-hint">Change the type in the YAML tab.</p>}
      <Connections editor={editor} id={entry.id} actions={actions} />
      <div><Button kind="danger" onPress={actions.remove}>Delete step {entry.id}</Button></div>
    </div>
  )
}
