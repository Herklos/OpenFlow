// Records as cards in columns. A card is dragged, or moved with its "Move to" menu; it shows in its new place at
// once and goes back, with the reason, when the change is refused.
import { useEffect, useRef, useState } from "react"
import { Link } from "expo-router"
import { useFlow } from "../../api/live.tsx"
import { Board } from "../../blocks/board"
import { Menu } from "../../ui/menu"
import { FieldValue } from "../field-value"
import { Late } from "../late"
import { applyPending, conflictText, fieldTitle, fieldValue, groupColumns, isMoney, movable, moveChange, moveGesture, recordHref, totalText, type Column, type Pending } from "../model/records.ts"
import type { RecordsData } from "./records-view"
import { useRecordGesture } from "../use-record-gesture.ts"

/** A card is read at a glance; the rest is on the page of the record. */
const CARD_FIELDS = 5

export function RecordBoard({ data, limit }: { data: RecordsData; limit?: number }) {
  const { kind, group_by: by, refs } = data
  const { blocked } = useFlow()
  const send = useRecordGesture()
  const [pending, setPending] = useState<Pending>({})
  const [said, setSaid] = useState("")
  const [refused, setRefused] = useState("")
  const [moved, setMoved] = useState("")
  const root = useRef<HTMLDivElement>(null)
  const sent = new Map(data.counts ? groupColumns(kind, by, data.records, refs).map((c) => [c.id, c.count]) : [])
  // A long column arrives cut: what was left out still counts.
  const columns = groupColumns(kind, by, applyPending(data.records, pending), refs).map((c) => ({ ...c, count: c.count + Math.max(0, (data.counts?.[c.id] ?? 0) - (sent.get(c.id) ?? 0)) }))
  const money = data.columns.find((name) => name !== by && isMoney(kind, name))
  // A sum of some of the cards would be read as the sum of all.
  const summed = columns.map((c) => ({ ...c, about: money && c.cards.length === c.count ? totalText(kind, money, c.cards) : undefined }))
  const shown = limit ? summed.map((c) => ({ ...c, cards: c.cards.slice(0, limit) })) : summed
  const moves = !blocked && movable(kind, by)
  // The card is drawn anew in its column: the keyboard follows it there.
  useEffect(() => {
    if (!moved) return
    const card = [...root.current?.querySelectorAll<HTMLElement>("[data-record]") ?? []].find((el) => el.dataset.record === moved)
    const to = card?.querySelector<HTMLElement>("[aria-haspopup]") ?? root.current?.querySelector<HTMLElement>(".of-column-pick select")
    to?.focus()
    setMoved("")
  }, [moved])
  const move = async (id: string, to: string, follow: boolean) => {
    const record = data.records.find((r) => r.id === id)
    const column = columns.find((c) => c.id === to)
    if (!record || !column || pending[id]?.base === record.hash) return
    setRefused("")
    setSaid(`Moving ${id} to ${column.title}.`)
    setPending((now) => ({ ...now, [id]: { base: record.hash, change: moveChange(by, column.value) } }))
    if (follow) setMoved(id)
    const sent = await send(moveGesture(record, by, column.value), `Moved ${id} to ${column.title}.`)
    if (sent.ok) return setSaid(sent.queued ? `${id} moves to ${column.title} when a host is running.` : `Moved ${id} to ${column.title}.`)
    setPending((now) => { const { [id]: _, ...rest } = now; return rest })
    setSaid("")
    setRefused(sent.conflict ? conflictText(id) : `${id} was not moved. ${sent.message}`)
    if (follow) setMoved(id)
  }
  return (
    <div ref={root} className="of-rec-board">
      <p className="of-hidden" role="status">{said}</p>
      {refused ? <div className="of-banner failed" role="alert"><span>{refused}</span></div> : null}
      <Board<Column["cards"][number]>
        columns={shown}
        keyOf={(record) => record.id}
        opensOn={(columns.find((c) => c.count) ?? columns[0])?.id ?? ""}
        onMove={moves ? (id, to) => { void move(id, to, false) } : undefined}
        card={(record, column, drag) => {
          const fields = data.columns.filter((name) => name !== by && name !== "title" && name !== "status" && fieldValue(record, name) !== null && fieldValue(record, name) !== "").slice(0, CARD_FIELDS)
          const titles = columns.map((c) => c.title)
          const label = (c: Column) => (titles.indexOf(c.title) === titles.lastIndexOf(c.title) ? c.title : `${c.title} (${String(c.value)})`)
          return (
            <li className="of-card" data-record={record.id} {...drag}>
              <h3><Link href={recordHref(record.id)}>{record.title || record.id}</Link></h3>
              <p className="id">{record.id}</p>
              {fields.length ? (
                <dl>
                  {fields.map((name) => <div key={name}><dt>{fieldTitle(kind, name)}</dt><dd><FieldValue kind={kind} name={name} value={fieldValue(record, name)} fields={record.fields} refs={refs} compact /><Late kind={kind} record={record} name={name} /></dd></div>)}
                </dl>
              ) : null}
              {moves && columns.length > 1 ? (
                <div className="move">
                  <Menu label={`Move ${record.id} to`} small items={columns.filter((c) => c.id !== column.id).map((c) => ({ label: label(c), onSelect: () => { void move(record.id, c.id, true) } }))}>
                    <span>Move to</span><span className="of-hidden">, {record.id}</span>
                  </Menu>
                </div>
              ) : null}
            </li>
          )
        }}
      />
    </div>
  )
}
