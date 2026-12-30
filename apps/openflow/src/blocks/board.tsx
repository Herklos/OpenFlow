// Columns of cards with a heading and a count. A phone shows one column, picked from a list. With `onMove` a card
// can be dragged to another column; the caller also gives each card a control for keyboard and touch.
import { Fragment, useState, type DragEvent, type ReactNode } from "react"
import { useViewport } from "../../../openboard/src/theme"
import { Select } from "../ui/select"

export type BoardColumn<T> = { id: string; title: string; count: number; cards: T[]; /** Said beside the count, such as a sum. */ about?: string }

/** Spread on the card's `li` so that it can be dragged. Empty when cards do not move. */
export type DragProps = { draggable?: boolean; onDragStart?: (e: DragEvent<HTMLElement>) => void; onDragEnd?: () => void }

export function Board<T>({ columns, keyOf, card, opensOn, onMove }: {
  columns: BoardColumn<T>[]
  keyOf: (card: T) => string
  /** Draws one `li`. */
  card: (card: T, column: BoardColumn<T>, drag: DragProps) => ReactNode
  /** The column a phone opens on. */
  opensOn: string
  onMove?: (key: string, to: string) => void
}) {
  const { isPhone } = useViewport()
  const [picked, setPicked] = useState("")
  const [dragged, setDragged] = useState<{ key: string; from: string } | null>(null)
  const [over, setOver] = useState("")
  const only = isPhone ? (columns.some((c) => c.id === picked) ? picked : opensOn) : ""
  const done = () => { setDragged(null); setOver("") }
  const drag = (key: string, from: string): DragProps => (onMove && !isPhone ? {
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move"
      e.dataTransfer.setData("text/plain", key)
      const box = e.currentTarget.getBoundingClientRect()
      e.dataTransfer.setDragImage(e.currentTarget, e.clientX - box.left, e.clientY - box.top)
      setDragged({ key, from })
    },
    onDragEnd: done,
  } : {})
  const target = (id: string) => (dragged && dragged.from !== id ? {
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(id) },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((now) => (now === id ? "" : now)) },
    onDrop: (e: DragEvent) => { e.preventDefault(); onMove?.(dragged.key, id); done() },
  } : {})
  return (
    <>
      {isPhone ? (
        <div className="of-column-pick">
          <Select label="Column" value={only} onChange={setPicked} options={columns.map((c) => ({ value: c.id, label: `${c.title}, ${c.count}${c.about ? `, ${c.about}` : ""}` }))} />
        </div>
      ) : null}
      <div className="of-board" tabIndex={0} role="group" aria-label="Board columns">
        {columns.filter((c) => !only || c.id === only).map((column) => (
          <section key={column.id} className={column.count || only ? "of-col" : "of-col empty"} aria-label={`${column.title}, ${column.count}`} {...target(column.id)}>
            <h2><span>{column.title}</span>{column.about ? <span className="about">{column.about}</span> : null}<span className="count">{column.count}</span></h2>
            {over === column.id ? <p className="of-drop">Drop here to move to {column.title}</p> : null}
            {column.cards.length ? (
              <ul>
                {column.cards.map((item) => <Fragment key={keyOf(item)}>{card(item, column, drag(keyOf(item), column.id))}</Fragment>)}
              </ul>
            ) : only ? <p className="none">Nothing here.</p> : null}
            {column.count > column.cards.length ? <p className="none">{column.cards.length ? `The newest ${column.cards.length} of ${column.count} are shown.` : `${column.count} not shown.`}</p> : null}
          </section>
        ))}
      </div>
    </>
  )
}
