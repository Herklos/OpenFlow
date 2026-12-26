// A list to pick from in an editor of a file: what it is, a line about it, and its order by button or drag.
import { useState } from "react"
import { StatusMark } from "../../ui/status"
import { Order } from "./fields"

export type PickItem = { key: string; title: string; sub?: string; wrong?: number }

export function PickRow({ item, current, onPick, own }: { item: PickItem; current: boolean; onPick: () => void; /** The file's own settings, above the lists. */ own?: boolean }) {
  return (
    <button type="button" className={own ? "pick domain" : "pick"} aria-current={current} onClick={onPick}>
      <span className="title">{item.title}</span>
      {item.sub ? <span className="sub">{item.sub}</span> : null}
      {item.wrong ? <span className="wrong"><StatusMark status="failed" />{item.wrong === 1 ? "1 error" : `${item.wrong} errors`}</span> : null}
    </button>
  )
}

export function PickList({ items, picked, onPick, onMove, onRemove }: { items: PickItem[]; picked: number | null; onPick: (index: number) => void; onMove: (from: number, to: number) => void; onRemove: (index: number) => void }) {
  const [dragged, setDragged] = useState<number | null>(null)
  return (
    <ol>
      {items.map((item, i) => (
        <li
          key={item.key}
          draggable
          onDragStart={(e) => { e.dataTransfer.setData("text/plain", item.title); setDragged(i) }}
          onDragOver={(e) => { if (dragged !== null) e.preventDefault() }}
          onDrop={(e) => { e.preventDefault(); if (dragged !== null && dragged !== i) onMove(dragged, i); setDragged(null) }}
          onDragEnd={() => setDragged(null)}
        >
          <PickRow item={item} current={picked === i} onPick={() => onPick(i)} />
          <Order name={item.title} index={i} count={items.length} onMove={(to) => onMove(i, to)} onRemove={() => onRemove(i)} />
        </li>
      ))}
    </ol>
  )
}
