// The questions the editors of files ask: which version to keep, and whether to leave.
import { diffLines } from "../model/text.ts"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import type { FileEditor } from "./use-file-editor.ts"

export function ConflictDialog({ editor }: { editor: FileEditor }) {
  const conflict = editor.conflict
  return (
    <Dialog open={Boolean(conflict)} title="The file changed on disk" onClose={editor.closeConflict} wide>
      {conflict ? (
        <>
          <p className="of-ed-hint">{conflict.hash ? "Someone saved this file after you opened it. Lines marked with a minus are on disk, lines marked with a plus are yours." : "The file was removed after you opened it."}</p>
          <pre className="of-ed-diff" tabIndex={0} aria-label="Difference between the file on disk and your version">
            {diffLines(conflict.source, editor.text).map((line, i) => (
              <span key={i} className={line.kind}>{line.kind === "removed" ? "- " : line.kind === "added" ? "+ " : line.kind === "gap" ? "..." : "  "}{line.text}{"\n"}</span>
            ))}
          </pre>
          <div className="of-ed-actions">
            <Button kind="primary" busy={editor.busy} onPress={() => { void editor.save(conflict.hash ?? "") }}>Keep my version</Button>
            {conflict.hash ? <Button onPress={editor.takeTheirs}>Use the version on disk</Button> : null}
            <Button kind="quiet" onPress={editor.closeConflict}>Decide later</Button>
          </div>
        </>
      ) : null}
    </Dialog>
  )
}

export function LeaveDialog({ open, editor, onClose, onSave, onExit }: { onSave: () => Promise<boolean>; open: boolean; editor: FileEditor; onClose: () => void; onExit: () => void }) {
  return (
    <Dialog open={open} title="Leave with unsaved changes?" onClose={onClose}>
      {editor.errors ? <p className="of-ed-hint">It has errors, so it cannot be saved yet. A draft is kept in this browser.</p> : null}
      <div className="of-ed-actions">
        <Button kind="primary" disabled={Boolean(editor.errors) || Boolean(editor.blocked)} busy={editor.busy} onPress={() => { onClose(); void onSave().then((saved) => { if (saved) onExit() }) }}>Save and leave</Button>
        <Button onPress={onExit}>Keep a draft and leave</Button>
        <Button kind="danger" onPress={() => { editor.discard(); onExit() }}>Discard changes and leave</Button>
      </div>
    </Dialog>
  )
}
