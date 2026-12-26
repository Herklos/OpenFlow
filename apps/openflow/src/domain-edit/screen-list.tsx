// The domain and its screens in order: pick one, add, reorder by button or drag, delete.
import type { ScreenType } from "../../../../src/flow/types.ts"
import { problemsAt } from "../edit/file/fields"
import { PickList, PickRow } from "../edit/file/pick-list"
import type { FileEditor } from "../edit/file/use-file-editor.ts"
import { Menu } from "../ui/menu"
import { idOf, screenName, SCREENS, screensOf } from "./model.ts"

/** The domain's own settings, or a screen by its place. */
export type Picked = "domain" | number | null

type Props = { editor: FileEditor; picked: Picked; onPick: (next: Picked) => void; onAdd: (type: ScreenType) => void; onMove: (from: number, to: number) => void; onRemove: (index: number) => void }

export function ScreenList({ editor, picked, onPick, onAdd, onMove, onRemove }: Props) {
  const errors = editor.problems.filter((p) => p.severity === "error")
  const items = screensOf(editor.data).map((screen, i) => {
    const title = typeof screen.title === "string" && screen.title ? screen.title : screenName(screen.type)
    return { key: `${idOf(screen)}/${i}`, title, sub: title === screenName(screen.type) ? undefined : screenName(screen.type), wrong: problemsAt(editor, ["screens", i]).filter((p) => p.severity === "error").length }
  })
  return (
    <div className="of-screen-list">
      <PickRow own item={{ key: "domain", title: "Domain", sub: "Title, description, colour and flows", wrong: errors.filter((p) => !p.path.startsWith("screens.")).length }} current={picked === "domain"} onPick={() => onPick("domain")} />
      <h2>Screens</h2>
      <PickList items={items} picked={typeof picked === "number" ? picked : null} onPick={onPick} onMove={onMove} onRemove={onRemove} />
      <div className="add">
        <Menu label="Add a screen" items={SCREENS.map((s) => ({ label: s.name, hint: s.hint, onSelect: () => onAdd(s.type) }))}>Add a screen</Menu>
      </div>
    </div>
  )
}
