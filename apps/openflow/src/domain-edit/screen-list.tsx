// The domain and its screens in order: pick one, add, reorder by button or drag, delete.
import { useState } from "react"
import { Menu } from "../ui/menu"
import { StatusMark } from "../ui/status"
import { Order, problemsAt } from "./fields"
import { idOf, screenName, SCREENS, screensOf } from "./model.ts"
import type { ScreenType } from "../../../../src/flow/types.ts"
import type { DomainEditor } from "./use-domain-editor.ts"

/** The domain's own settings, or a screen by its place. */
export type Picked = "domain" | number | null

type Props = { editor: DomainEditor; picked: Picked; onPick: (next: Picked) => void; onAdd: (type: ScreenType) => void; onMove: (from: number, to: number) => void; onRemove: (index: number) => void }

export function ScreenList({ editor, picked, onPick, onAdd, onMove, onRemove }: Props) {
  const screens = screensOf(editor.data)
  const [dragged, setDragged] = useState<number | null>(null)
  const domainWrong = editor.problems.some((p) => p.severity === "error" && !p.path.startsWith("screens."))
  return (
    <div className="of-screen-list">
      <button type="button" className="pick domain" aria-current={picked === "domain"} onClick={() => onPick("domain")}>
        <span className="title">Domain</span>
        <span className="sub">Title, description, colour and flows</span>
        {domainWrong ? <span className="wrong"><StatusMark status="failed" />Has errors</span> : null}
      </button>
      <h2>Screens</h2>
      <ol>
        {screens.map((screen, i) => {
          const name = typeof screen.title === "string" && screen.title ? screen.title : screenName(screen.type)
          const wrong = problemsAt(editor, ["screens", i]).filter((p) => p.severity === "error").length
          return (
            <li
              key={`${idOf(screen)}/${i}`}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData("text/plain", name); setDragged(i) }}
              onDragOver={(e) => { if (dragged !== null) e.preventDefault() }}
              onDrop={(e) => { e.preventDefault(); if (dragged !== null && dragged !== i) onMove(dragged, i); setDragged(null) }}
              onDragEnd={() => setDragged(null)}
            >
              <button type="button" className="pick" aria-current={picked === i} onClick={() => onPick(i)}>
                <span className="title">{name}</span>
                {name === screenName(screen.type) ? null : <span className="sub">{screenName(screen.type)}</span>}
                {wrong ? <span className="wrong"><StatusMark status="failed" />{wrong === 1 ? "1 error" : `${wrong} errors`}</span> : null}
              </button>
              <Order name={name} index={i} count={screens.length} onMove={(to) => onMove(i, to)} onRemove={() => onRemove(i)} />
            </li>
          )
        })}
      </ol>
      <div className="add">
        <Menu label="Add a screen" items={SCREENS.map((s) => ({ label: s.name, hint: s.hint, onSelect: () => onAdd(s.type) }))}>Add a screen</Menu>
      </div>
    </div>
  )
}
