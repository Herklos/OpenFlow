// The domain editor (/domain?name=x&edit=1): settings and screens as forms, or the YAML itself.
import { useState } from "react"
import type { ScreenType } from "../../../../src/flow/types.ts"
import type { DomainPayload, FlowsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { useKeys } from "../edit/state/use-keys.ts"
import { flowsKey } from "../model/stream.ts"
import { Problems } from "../ui/banner"
import { Button } from "../ui/button"
import { TextArea } from "../ui/field"
import { Segmented } from "../ui/segmented"
import { Split, useSplitWide } from "../blocks/split"
import { ConflictDialog, LeaveDialog } from "./dialogs"
import { DomainForm } from "./domain-form"
import { addScreen, move, remove, screenName, screensOf, valueAt } from "./model.ts"
import { ScreenForm } from "./screen-form"
import { ScreenList, type Picked } from "./screen-list"
import { useDomainEditor } from "./use-domain-editor.ts"
import "../edit/edit.css"
import "../styles/domains.css"

export function DomainEditScreen({ name, payload, onExit }: { name: string; payload: DomainPayload; onExit: () => void }) {
  const app = useFlow()
  const editor = useDomainEditor(name, payload)
  const found = useResource<FlowsPayload>(app.client, "/flows", flowsKey(app.live))
  const flows = found.data?.flows ?? []
  const wide = useSplitWide()
  const [tab, setTab] = useState<"form" | "yaml">("form")
  const [picked, setPicked] = useState<Picked>(null)
  const [leaving, setLeaving] = useState(false)
  const [deleted, setDeleted] = useState<{ name: string; text: string } | null>(null)
  const screens = screensOf(editor.data)
  // Wide, something is always shown; narrow, the list is, until something is picked.
  const chosen: Picked = typeof picked === "number" ? (screens.length ? Math.min(picked, screens.length - 1) : "domain") : picked
  const shown: Picked = chosen ?? (wide ? "domain" : null)

  const save = () => { if (editor.dirty && !editor.errors) void editor.save() }
  useKeys({ save, undo: editor.undo, redo: editor.redo, remove: () => {}, escape: () => {} })

  const act = (operation: (text: string) => string, label: string): boolean => {
    const done = editor.apply(operation, label)
    editor.seal()
    return done
  }
  const add = (type: ScreenType) => { if (act((text) => addScreen(text, type), `Add a ${screenName(type)} screen`)) setPicked(screens.length) }
  const reorder = (from: number, to: number) => {
    if (act((text) => move(text, ["screens"], from, to), "Move a screen") && chosen === from) setPicked(to)
  }
  const drop = (index: number) => {
    const screen = screens[index]!
    const label = typeof screen.title === "string" && screen.title ? screen.title : screenName(screen.type)
    let after = ""
    if (!act((text) => (after = remove(text, ["screens"], index)), `Delete ${label}`)) return
    setDeleted({ name: label, text: after })
    if (chosen === index) setPicked(null)
  }

  const why = editor.blocked || (editor.errors ? `Fix ${editor.errors === 1 ? "the error" : `the ${editor.errors} errors`} first.` : "")
  const count = editor.problems.filter((p) => p.severity === "error").length
  const status = editor.blocked || (count ? `${count} ${count === 1 ? "error" : "errors"}` : editor.checking ? "Checking" : editor.dirty ? "Unsaved changes" : "Saved")
  const title = valueAt(editor.data, ["title"])
  const screen = typeof shown === "number" ? screens[shown] : undefined

  return (
    <div className="of-ed">
      <div className="of-ed-bar">
        <div className="of-ed-name">
          <h1>{typeof title === "string" && title ? title : name}</h1>
          <button type="button" className={`of-ed-status${count ? " failed" : ""}`} aria-live="polite" onClick={() => setPicked("domain")}>{status}</button>
        </div>
        <div className="of-ed-tools">
          <Segmented label="Editor view" value={tab} onChange={setTab} options={[{ value: "form", label: "Settings" }, { value: "yaml", label: "YAML" }]} />
          <Button disabled={!editor.canUndo} title={editor.undoLabel ? `Undo: ${editor.undoLabel}` : undefined} onPress={editor.undo}>Undo</Button>
          <Button disabled={!editor.canRedo} title={editor.redoLabel ? `Redo: ${editor.redoLabel}` : undefined} onPress={editor.redo}>Redo</Button>
        </div>
        <div className="of-ed-finish">
          <Button kind="primary" busy={editor.busy} disabled={!editor.dirty || Boolean(why)} title={why || undefined} onPress={save}>Save</Button>
          <Button onPress={() => { if (editor.dirty) setLeaving(true); else onExit() }}>Done</Button>
        </div>
      </div>
      {editor.draft ? (
        <div className="of-ed-draft" role="status">
          <span>You left changes here that were not saved.</span>
          <Button small onPress={editor.restoreDraft}>Restore them</Button>
          <Button small kind="quiet" onPress={editor.discardDraft}>Discard them</Button>
        </div>
      ) : null}
      {deleted && deleted.text === editor.text ? (
        <div className="of-ed-draft" role="status">
          <span>Deleted the screen {deleted.name}.</span>
          <Button small onPress={() => { editor.undo(); setDeleted(null) }}>Undo delete</Button>
        </div>
      ) : null}
      {tab === "yaml" ? (
        <div className="of-page">
          <div className="of-column wide of-yaml">
            <Problems problems={editor.problems} />
            <TextArea value={editor.text} onChange={editor.write} label={`YAML of ${name}`} rows={editor.text.split("\n").length + 1} readOnly={Boolean(app.blocked)} mono />
          </div>
        </div>
      ) : !editor.readable ? (
        <div className="of-page">
          <div className="of-column">
            <p>This file is not valid YAML, so it can only be edited as text.</p>
            <Problems problems={editor.problems} />
            <Button onPress={() => setTab("yaml")}>Open the YAML</Button>
          </div>
        </div>
      ) : (
        <Split
          label="Domain and screens"
          onBack={() => setPicked(null)}
          list={<ScreenList editor={editor} picked={shown} onPick={setPicked} onAdd={add} onMove={reorder} onRemove={drop} />}
          detail={shown === null ? null : (
            <div className="of-domain-form">
              {screen ? <ScreenForm key={shown} editor={editor} index={shown as number} screen={screen} flows={flows} /> : <DomainForm editor={editor} flows={flows} />}
            </div>
          )}
        />
      )}
      <ConflictDialog editor={editor} />
      <LeaveDialog open={leaving} editor={editor} onClose={() => setLeaving(false)} onExit={onExit} />
    </div>
  )
}
