// The frame of an editor of one file: its bar, a draft left behind, the form or the YAML itself, and the questions on
// a conflict or on leaving.
import { useState, type ReactNode } from "react"
import { Split } from "../../blocks/split"
import { Problems } from "../../ui/banner"
import { Button } from "../../ui/button"
import { TextArea } from "../../ui/field"
import { Segmented } from "../../ui/segmented"
import { useKeys } from "../state/use-keys.ts"
import { ConflictDialog, LeaveDialog } from "./dialogs"
import type { FileEditor } from "./use-file-editor.ts"
import "../edit.css"
import "../../styles/domains.css"

type Props = {
  editor: FileEditor
  title: string
  /** What the two columns hold, for a screen reader. */
  label: string
  list: ReactNode
  /** Null on a narrow screen while nothing is picked. */
  detail: ReactNode | null
  onBack: () => void
  /** Shows the file's own settings, where errors without a place are listed. */
  onStatus: () => void
  /** Asks what has to be asked, then saves. */
  onSave?: () => Promise<boolean>
  /** The last thing deleted, with the text right after: it can be undone while nothing else changed. */
  deleted?: Deleted | null
  onExit: () => void
}
export type Deleted = { name: string; text: string }

export function FileFrame({ editor, title, label, list, detail, onBack, onStatus, onSave = () => editor.save(), deleted, onExit }: Props) {
  const [tab, setTab] = useState<"form" | "yaml">("form")
  const [leaving, setLeaving] = useState(false)
  const save = () => { if (editor.dirty && !editor.errors) void onSave() }
  useKeys({ save, undo: editor.undo, redo: editor.redo, remove: () => {}, escape: () => {} })
  const why = editor.blocked || (editor.errors ? `Fix ${editor.errors === 1 ? "the error" : `the ${editor.errors} errors`} first.` : "")
  const count = editor.problems.filter((p) => p.severity === "error").length
  const status = editor.blocked || (count ? `${count} ${count === 1 ? "error" : "errors"}` : editor.checking ? "Checking" : editor.dirty ? "Unsaved changes" : "Saved")
  return (
    <div className="of-ed">
      <div className="of-ed-bar">
        <div className="of-ed-name">
          <h1>{title}</h1>
          <button type="button" className={`of-ed-status${count ? " failed" : ""}`} aria-live="polite" onClick={onStatus}>{status}</button>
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
          <span>Deleted {deleted.name}.</span>
          <Button small onPress={() => editor.undo()}>Undo delete</Button>
        </div>
      ) : null}
      {tab === "yaml" ? (
        <div className="of-page">
          <div className="of-column wide of-yaml">
            <Problems problems={editor.problems} />
            <TextArea value={editor.text} onChange={editor.write} label={`YAML of ${editor.name}`} rows={editor.text.split("\n").length + 1} readOnly={Boolean(editor.blocked)} mono />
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
        <Split label={label} onBack={onBack} list={list} detail={detail === null ? null : <div className="of-domain-form">{detail}</div>} />
      )}
      <ConflictDialog editor={editor} />
      <LeaveDialog open={leaving} editor={editor} onSave={onSave} onClose={() => setLeaving(false)} onExit={onExit} />
    </div>
  )
}
