// The visual editor: a palette of steps, the stage, and the inspector of whatever is selected.
import { useState } from "react"
import { useRouter } from "expo-router"
import { useViewport } from "../../../../openboard/src/theme"
import type { NodeType } from "../../../../../src/flow/types.ts"
import { GraphView } from "../../graph/graph-view"
import { panelKeys } from "../../graph/focus.ts"
import type { Selection, StageEdit } from "../../graph/contract.ts"
import { Button, Dialog } from "../../ui"
import { removeEdge } from "../model/edges.ts"
import { setPosition, tidy } from "../model/fields.ts"
import { addStep, canJoin, connect, deleteNode, type Added, type Where } from "../model/nodes.ts"
import { useEditor, type Props } from "../state/use-editor.ts"
import { useKeys } from "../state/use-keys.ts"
import { useLookups } from "../state/use-lookups.ts"
import { AddPopover, type Anchor } from "./add-popover"
import { AddDialog, ConflictDialog, DeleteDialog, KindList, LeaveDialog } from "./dialogs"
import { EdgeForm } from "./edge-form"
import { FlowForm } from "./flow-form"
import { NodeForm, type Actions } from "./node-form"
import { SaveRun } from "./save-run"

/** Open while the list of kinds is: where the step goes, and the button it was opened from. */
type Adding = { where: Where; anchor?: Anchor } | null

const anchorAt = (element: Element | null | undefined): Anchor | undefined =>
  element instanceof HTMLElement && element !== document.body ? { element, rect: element.getBoundingClientRect() } : undefined

export function EditScreen(props: Props) {
  const editor = useEditor(props)
  const lookups = useLookups()
  const { isPhone, width } = useViewport()
  const router = useRouter()
  /** The step just added, whose name is ready to be typed over. */
  const [naming, setNaming] = useState("")
  const [adding, setAdding] = useState<Adding>(null)
  const [deleting, setDeleting] = useState("")
  const [leaving, setLeaving] = useState(false)
  const [sheet, setSheet] = useState(false)
  const model = editor.model
  const selected = editor.selected
  const entry = selected?.kind === "node" ? model?.nodes.find((n) => n.id === selected.id) : undefined
  const edge = selected?.kind === "edge" ? model?.def.edges.find((e) => e.id === selected.id) : undefined

  const add = (type: NodeType, where: Where) => {
    let added: Added | undefined
    const operation = (text: string) => {
      added = addStep(text, where, type)
      return added.source
    }
    setAdding(null)
    // On a phone the new step is left on the graph, to be opened with a tap.
    if (editor.apply(operation, "Add a step") && added) {
      editor.select({ kind: "node", id: added.id })
      // A phone would open its keyboard over the graph.
      if (isPhone) editor.say(`Added ${added.id}.`)
      else setNaming(added.id)
    }
  }
  /** Where the palette puts a step: on the selected line, after the selected step, or on its own. */
  const here: Where = edge ? { edge: edge.id } : entry ? { after: entry.id } : null
  const where = edge ? `on the line from ${edge.from} to ${edge.to}` : entry ? `after ${entry.id}` : "to the flow"

  const join = (from: string, to: string) => {
    let made: ReturnType<typeof connect> | undefined
    if (!editor.apply((text) => (made = connect(text, from, to)).source, `Connect ${from} to ${to}`) || !made) return
    editor.select({ kind: "edge", id: made.edge })
    if (made.loop) editor.say("That goes back, so it is a loop. It runs at most 3 times; change the limit here.")
  }
  const remove = (target: Selection = selected) => {
    if (!target) return
    if (target.kind === "edge") {
      const gone = model?.def.edges.find((e) => e.id === target.id)
      if (gone && editor.apply((text) => removeEdge(text, target.id), "Delete a line")) {
        editor.select(null)
        editor.say(`Deleted the line from ${gone.from} to ${gone.to}.`)
      }
    } else if (canJoin(editor.text, target.id)) setDeleting(target.id)
    else removeStep(target.id, false)
  }
  const removeStep = (id: string, joined: boolean) => {
    setDeleting("")
    if (editor.apply((text) => deleteNode(text, id, joined), `Delete ${id}`)) {
      editor.select(null)
      editor.say(`Deleted step ${id}. Undo brings it back.`)
    }
  }

  const ask = (place: Where, anchor?: Element | null) => setAdding({ where: place, anchor: anchorAt(anchor) })
  const stage: StageEdit = {
    onAddAfter: (node, anchor) => ask({ after: node }, anchor),
    onInsert: (id, anchor) => ask({ edge: id }, anchor),
    onConnect: join,
    onMove: (node, x, y) => { editor.apply((text) => setPosition(text, node, x, y), `Move ${node}`) },
    onDelete: remove,
  }
  const actions: Actions = { remove: () => remove(), connect: join, addAfter: (node) => ask({ after: node }, document.activeElement), insert: (id) => ask({ edge: id }, document.activeElement) }
  const save = () => { if (editor.dirty) void editor.save() }
  const exit = () => {
    props.onExit()
    // An empty `edit` would stay in the address; an undefined one is left out.
    router.setParams({ edit: undefined })
  }
  useKeys({ save, undo: editor.undo, redo: editor.redo, remove: () => remove(), escape: () => editor.select(null) })

  const inspector = !model ? null : entry ? <NodeForm editor={editor} entry={entry} lookups={lookups} actions={actions} naming={naming === entry.id} onNamed={() => setNaming("")} />
    : edge ? <EdgeForm editor={editor} edge={edge} actions={actions} />
    : <FlowForm editor={editor} />
  const why = editor.blocked || (editor.errors ? `Fix ${editor.errors === 1 ? "the error" : `the ${editor.errors} errors`} first.` : "")
  const count = editor.all.filter((p) => p.severity === "error").length
  const blank = !model?.def.nodes.length
  const spot = adding?.where ?? null
  const addTitle = !adding ? "" : !spot ? "Add a step" : "edge" in spot ? "Insert a step here" : `Add a step after ${spot.after}`
  const status = editor.blocked || (blank ? "No steps yet" : count ? `${count} ${count === 1 ? "error" : "errors"}` : editor.checking ? "Checking" : editor.dirty ? "Unsaved changes" : "Saved")

  return (
    <div className="of-ed">
      <div className="of-ed-bar">
        <div className="of-ed-name">
          <h1>{model?.def.title ?? props.name}</h1>
          <button type="button" className={`of-ed-status${count && !blank ? " failed" : ""}`} aria-live="polite" onClick={() => { editor.select(null); setSheet(true) }}>{status}</button>
        </div>
        <div className="of-ed-tools">
          <span className="of-ed-addmenu">
            <Button label={`Add a step ${where}`} onPress={() => ask(here, document.activeElement)}>Add step</Button>
          </span>
          <Button disabled={!editor.canUndo} title={editor.undoLabel ? `Undo: ${editor.undoLabel}` : undefined} onPress={editor.undo}>Undo</Button>
          <Button disabled={!editor.canRedo} title={editor.redoLabel ? `Redo: ${editor.redoLabel}` : undefined} onPress={editor.redo}>Redo</Button>
          {isPhone ? <Button onPress={() => { editor.select(null); setSheet(true) }}>Settings</Button> : <Button onPress={() => { editor.apply(tidy, "Tidy up") }}>Tidy up</Button>}
        </div>
        <div className="of-ed-finish">
          <Button kind="primary" busy={editor.busy} disabled={!editor.dirty || Boolean(why)} title={why || undefined} onPress={save}>Save</Button>
          <SaveRun editor={editor} why={why || (blank ? "Add a step first." : "")} />
          <Button onPress={() => { if (editor.dirty) setLeaving(true); else exit() }}>Done</Button>
        </div>
      </div>
      {editor.draft ? (
        <div className="of-ed-draft" role="status">
          <span>You left changes here that were not saved.</span>
          <Button small onPress={editor.restoreDraft}>Restore them</Button>
          <Button small kind="quiet" onPress={editor.discardDraft}>Discard them</Button>
        </div>
      ) : null}
      <div className="of-ed-body">
        {blank ? null : (
          <nav className="of-ed-palette" aria-label={`Add a step ${where}`}>
            <p>Add {where}</p>
            <KindList onPick={(type) => add(type, here)} />
          </nav>
        )}
        <div className="of-ed-stage">
          {model && model.def.nodes.length ? (
            <GraphView def={model.def} selected={selected} onSelect={(next) => { editor.select(next); setSheet(false) }} edit={stage} problems={editor.problems.marks} />
          ) : (
            <div className="of-ed-blank">
              <h2>This flow has no steps yet</h2>
              <p>Pick what the first one does.</p>
              <KindList onPick={(type) => add(type, null)} />
            </div>
          )}
        </div>
        {isPhone ? null : <aside className="of-ed-inspector" aria-label="Inspector" onKeyDown={panelKeys(entry?.id ?? "", () => editor.select(null))}>{inspector}</aside>}
      </div>
      {isPhone ? (
        <Dialog open={Boolean(entry || edge) || sheet} title={entry ? `Step ${entry.id}` : edge ? "Line" : "Flow settings"} onClose={() => { setSheet(false); editor.select(null) }} sheet>
          <div className="of-ed-sheet">{inspector}</div>
        </Dialog>
      ) : null}
      {adding?.anchor && width >= 720
        ? <AddPopover title={addTitle} anchor={adding.anchor} onPick={(type) => add(type, spot)} onClose={() => setAdding(null)} />
        : <AddDialog title={addTitle} onPick={(type) => add(type, spot)} onClose={() => setAdding(null)} />}
      <DeleteDialog node={deleting} onClose={() => setDeleting("")} onDelete={(joined) => removeStep(deleting, joined)} />
      <ConflictDialog editor={editor} />
      <LeaveDialog open={leaving} editor={editor} onClose={() => setLeaving(false)} onExit={exit} />
    </div>
  )
}
