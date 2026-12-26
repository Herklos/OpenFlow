// The editor of a kind of record (/records?kind=x&edit=1): its statuses in order and its fields, or the YAML itself.
import { useRef, useState } from "react"
import type { KindPayload, KindsPayload, SaveKindBody, SaveKindPayload, ValidateKindPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { useSplitWide } from "../blocks/split"
import { FileFrame, type Deleted } from "../edit/file/file-frame"
import { append, move, remove } from "../edit/file/ops.ts"
import { PickList, PickRow } from "../edit/file/pick-list"
import { useFileEditor, type FileSort } from "../edit/file/use-file-editor.ts"
import { plural } from "../model/format.ts"
import { recordsKey } from "../model/stream.ts"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { Menu } from "../ui/menu"
import { FieldForm, KindForm, StatusForm } from "./kind-forms"
import { addField, fieldsOf, moveField, newStatus, removeField, shapeName, SHAPES, statusesOf, titleOf, type ShapeId } from "./model.ts"
import { movesOf, noRenames, planOf, quiet, rename, type Part, type Plan } from "./moves.ts"
import { SaveDialog } from "./save-dialog"

type Picked = { part: "kind" } | { part: Part; index: number } | null

function sortOf(name: string): FileSort {
  const path = `/kinds/${encodeURIComponent(name)}`
  return {
    key: `kind:${name}`, changed: "kind_changed",
    load: (client) => client.get<KindPayload>(path),
    check: async (client, source) => (await client.post<ValidateKindPayload>(`${path}/validate`, { source })).problems,
    put: async (client, body, moves) => {
      const done = await client.put<SaveKindPayload>(path, { ...body, ...(moves ? { moves } : {}) } as SaveKindBody)
      return done.changed ? `Saved, and changed ${plural(done.changed, "record")}.` : "Saved."
    },
  }
}

/** A name typed under a list, for what is added to it. */
function Adder({ label, children }: { label: string; children: (text: string, clear: () => void) => React.ReactNode }) {
  const [text, setText] = useState("")
  return <div className="add of-adder"><Input label={label} placeholder={label} value={text} onChange={setText} />{children(text.trim(), () => setText(""))}</div>
}

function Editor({ name, payload, onExit }: { name: string; payload: KindPayload; onExit: () => void }) {
  const app = useFlow()
  const editor = useFileEditor(name, payload, sortOf(name))
  const kinds = useResource<KindsPayload>(app.client, "/kinds", recordsKey(app.live)).data?.kinds ?? []
  const wide = useSplitWide()
  const [picked, setPicked] = useState<Picked>(null)
  const [deleted, setDeleted] = useState<Deleted | null>(null)
  const [renames, setRenames] = useState(noRenames)
  const [asking, setAsking] = useState<Plan | null>(null)
  const answer = useRef<(saved: boolean) => void>(() => {})
  const statuses = statusesOf(editor.data)
  const fields = fieldsOf(editor.data)
  const status = picked?.part === "statuses" ? statuses[picked.index] : undefined
  const field = picked?.part === "fields" ? fields[picked.index] : undefined
  const own = picked?.part === "kind" || (!status && !field && wide)

  const act = (operation: (text: string) => string, label: string): boolean => {
    const done = editor.apply(operation, label)
    editor.seal()
    return done
  }
  const reorder = (part: Part) => (from: number, to: number) => {
    const done = act((text) => (part === "statuses" ? move(text, ["statuses"], from, to) : moveField(text, from, to)), `Move a ${part === "statuses" ? "status" : "field"}`)
    if (done && picked?.part === part && picked.index === from) setPicked({ part, index: to })
  }
  const drop = (part: Part) => (index: number) => {
    let after = ""
    const title = part === "statuses" ? `the status ${titleOf(statuses[index]!)}` : `the field ${titleOf(fields[index]!)}`
    if (!act((text) => (after = part === "statuses" ? remove(text, ["statuses"], index) : removeField(text, fields[index]!.name)), `Delete ${title}`)) return
    setDeleted({ name: title, text: after })
    if (picked?.part === part) setPicked(null)
  }
  const addStatus = (title: string, clear: () => void) => {
    if (!title || !act((text) => append(text, ["statuses"], newStatus(title, statuses.map((s) => s.id))), "Add a status")) return
    clear()
    setPicked({ part: "statuses", index: statuses.length })
  }
  const add = (title: string, shape: ShapeId, clear: () => void) => {
    if (!act((text) => addField(text, title, shape).source, "Add a field")) return
    clear()
    setPicked({ part: "fields", index: fields.length })
  }
  const store = async (chosen: Record<string, string>, plan: Plan): Promise<boolean> => {
    const saved = await editor.save(undefined, movesOf(plan, chosen))
    if (saved) setRenames(noRenames)
    return saved
  }
  const save = async (): Promise<boolean> => {
    // What records hold may have changed since the editor was opened.
    const now = await app.client.get<KindPayload>(`/kinds/${encodeURIComponent(name)}`).catch(() => payload)
    const plan = planOf(editor.saved, editor.text, renames, now.used)
    if (quiet(plan, payload.mentions)) return store({}, plan)
    setAsking(plan)
    return new Promise((resolve) => { answer.current = resolve })
  }
  const close = (saved: boolean) => { setAsking(null); answer.current(saved) }

  const errors = editor.problems.filter((p) => p.severity === "error")
  const wrong = (path: string) => errors.filter((p) => p.path === path || p.path.startsWith(`${path}.`)).length
  const title = editor.data.title
  const list = (
    <div className="of-screen-list">
      <PickRow own item={{ key: "kind", title: "Kind", sub: "Title, description and prefix", wrong: errors.filter((p) => !/^(statuses|fields)\./.test(p.path)).length }} current={own} onPick={() => setPicked({ part: "kind" })} />
      <h2>Statuses, first to last</h2>
      <PickList picked={status && picked && "index" in picked ? picked.index : null} onPick={(index) => setPicked({ part: "statuses", index })} onMove={reorder("statuses")} onRemove={drop("statuses")}
        items={statuses.map((s, i) => ({ key: `${s.id} ${i}`, title: titleOf(s), sub: s.done ? "Finished" : undefined, wrong: wrong(`statuses.${i}`) }))} />
      <Adder label="New status">{(text, clear) => <Button disabled={!text} onPress={() => addStatus(text, clear)}>Add</Button>}</Adder>
      <h2>Fields</h2>
      <PickList picked={field && picked && "index" in picked ? picked.index : null} onPick={(index) => setPicked({ part: "fields", index })} onMove={reorder("fields")} onRemove={drop("fields")}
        items={fields.map((f) => ({ key: f.name, title: titleOf(f), sub: [shapeName(f.spec), f.spec.deadline === true ? "deadline" : "", f.spec.required === true ? "required" : "", f.spec.personal === true ? "personal" : ""].filter(Boolean).join(", "), wrong: wrong(`fields.${f.name}`) }))} />
      <Adder label="New field">{(text, clear) => <Menu label="What the new field holds" items={SHAPES.map((s) => ({ label: s.name, hint: "hint" in s ? s.hint : undefined, onSelect: () => add(text || s.name, s.id, clear) }))}>Add</Menu>}</Adder>
    </div>
  )
  const common = { editor, payload }
  return (
    <>
      <FileFrame
        editor={editor} title={typeof title === "string" && title ? title : name} label="Kind, statuses and fields" onExit={onExit} onSave={save} deleted={deleted}
        onBack={() => setPicked(null)} onStatus={() => setPicked({ part: "kind" })} list={list}
        detail={status && picked?.part === "statuses" ? <StatusForm key={`s${picked.index}`} {...common} status={status} index={picked.index} onRename={(from, to) => setRenames((all) => rename(all, "statuses", from, to))} />
          : field && picked?.part === "fields" ? <FieldForm key={`f${picked.index}`} {...common} field={field} kinds={kinds} onRename={(from, to) => setRenames((all) => rename(all, "fields", from, to))} />
          : own ? <KindForm {...common} /> : null}
      />
      <SaveDialog open={asking !== null} plan={asking ?? { follow: [], strays: [], dropped: [] }} statuses={statuses} mentions={payload.mentions} busy={editor.busy}
        onClose={() => close(false)} onSave={(chosen) => { void store(chosen, asking!).then(close) }} />
    </>
  )
}

export function KindEditScreen({ name, onExit }: { name: string; onExit: () => void }) {
  const app = useFlow()
  const found = useResource<KindPayload>(app.client, `/kinds/${encodeURIComponent(name)}`, `${recordsKey(app.live)}.${app.live.flows}`)
  if (!found.data) return <div className="of-page"><div className="of-column">{found.error ? <><LoadError error={found.error} /><Button onPress={onExit}>Back</Button></> : <Loading />}</div></div>
  return <Editor key={name} name={name} payload={found.data} onExit={onExit} />
}
