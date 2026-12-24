// The questions the editor asks: which step, what to do with the gap, which version, and whether to leave.
import { Button, Dialog } from "../../ui"
import type { NodeType } from "../../../../../src/flow/types.ts"
import { GROUPS, KINDS } from "../model/kinds.ts"
import { diffLines } from "../model/text.ts"
import type { Editor } from "../state/use-editor.ts"
import { StopMark } from "./stop-mark"

export function KindList({ onPick, menu }: { onPick: (type: NodeType) => void; menu?: boolean }) {
  return (
    <div className="of-ed-kinds" role={menu ? "menu" : undefined}>
      {GROUPS.map((group) => (
        <div key={group} role="group" aria-label={group}>
          <p aria-hidden="true">{group}</p>
          <ul role={menu ? "none" : undefined}>
            {KINDS.filter((kind) => kind.group === group).map((kind) => (
              <li key={kind.type} role={menu ? "none" : undefined}>
                <button type="button" role={menu ? "menuitem" : undefined} title={`${kind.name}: ${kind.hint}`} onClick={() => onPick(kind.type)} data-testid={`add-${kind.type}`}>
                  <StopMark type={kind.type} />
                  <span className="name">{kind.name}</span>
                  <span className="hint">{kind.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

export function AddDialog({ title, onPick, onClose }: { title: string; onPick: (type: NodeType) => void; onClose: () => void }) {
  return (
    <Dialog open={Boolean(title)} title={title || "Add a step"} onClose={onClose} sheet>
      <KindList onPick={onPick} />
    </Dialog>
  )
}

export function DeleteDialog({ node, onDelete, onClose }: { node: string; onDelete: (join: boolean) => void; onClose: () => void }) {
  return (
    <Dialog open={Boolean(node)} title={`Delete step ${node}`} onClose={onClose}>
      <p className="of-ed-hint">The steps before and after it can be joined, so the flow still runs through.</p>
      <div className="of-ed-actions">
        <Button kind="danger" onPress={() => onDelete(true)}>Delete and join neighbours</Button>
        <Button kind="danger" onPress={() => onDelete(false)}>Delete and leave the gap</Button>
        <Button kind="quiet" onPress={onClose}>Keep it</Button>
      </div>
    </Dialog>
  )
}

export function ConflictDialog({ editor }: { editor: Editor }) {
  const conflict = editor.conflict
  return (
    <Dialog open={Boolean(conflict)} title="The file changed on disk" onClose={editor.closeConflict} wide>
      {conflict ? (
        <>
          <p className="of-ed-hint">{conflict.hash ? "Someone saved this flow after you opened it. Lines marked with a minus are on disk, lines marked with a plus are yours." : "The file was removed after you opened it."}</p>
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

export function LeaveDialog({ open, editor, onClose, onExit }: { open: boolean; editor: Editor; onClose: () => void; onExit: () => void }) {
  return (
    <Dialog open={open} title="Leave with unsaved changes?" onClose={onClose}>
      {editor.errors ? <p className="of-ed-hint">The flow has errors, so it cannot be saved yet. A draft is kept in this browser.</p> : null}
      <div className="of-ed-actions">
        <Button kind="primary" disabled={Boolean(editor.errors) || Boolean(editor.blocked)} busy={editor.busy} onPress={() => { void editor.save().then((saved) => { onClose(); if (saved) onExit() }) }}>Save and leave</Button>
        <Button onPress={onExit}>Keep a draft and leave</Button>
        <Button kind="danger" onPress={() => { editor.discard(); onExit() }}>Discard changes and leave</Button>
      </div>
    </Dialog>
  )
}
