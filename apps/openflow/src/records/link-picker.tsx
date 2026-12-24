// Picks the record or records a link field points to, by searching the records of that kind.
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { RecordsPayload } from "../../../../src/flow/web/contract-records.ts"
import { query } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { recordsKey } from "../model/stream.ts"
import { Button } from "../ui/button"
import { useFieldProps } from "../ui/field"
import { refTitle, type Refs } from "./model/records.ts"

const SHOWN = 8

/** `value`, once it has stood still for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

export function LinkPicker({ kind, label, many, value, refs, onChange }: {
  kind: string
  label: string
  many?: boolean
  value: string[]
  refs: Refs
  onChange: (ids: string[]) => void
}) {
  const field = useFieldProps()
  const flow = useFlow()
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Refs>({})
  const input = useRef<HTMLInputElement>(null)
  const wanted = useDebounced(text.trim(), 250)
  const found = useResource<RecordsPayload>(flow.client, open ? `/records${query({ kind, q: wanted })}` : null, recordsKey(flow.live))
  const last = useRef<RecordsPayload>(undefined)
  useEffect(() => { if (found.data) last.current = found.data }, [found.data])
  const list = (found.data ?? last.current)?.records.filter((r) => !value.includes(r.id)).slice(0, SHOWN) ?? []
  const known = { ...refs, ...picked }
  const pick = (id: string, title: string) => {
    setPicked((now) => ({ ...now, [id]: { id, kind, title } }))
    onChange(many ? [...value, id] : [id])
    setText("")
    setOpen(false)
    input.current?.focus()
    // Focus opens the list again; this closes it after that.
    setTimeout(() => setOpen(false), 0)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); input.current?.focus() }
    else if (e.key === "Enter" && e.target === input.current) {
      e.preventDefault()
      if (open && list[0]) pick(list[0].id, list[0].title)
      else setOpen(true)
    }
  }
  // A press on a result must not take focus from the input first: some browsers would close the list before the click.
  return (
    <div className="of-rec-picker" onKeyDown={onKey} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
      {value.length ? (
        <ul className="chosen" aria-label={`${label}, chosen`}>
          {value.map((id) => (
            <li key={id}>
              <span>{refTitle(known, id)} <span className="id">{id}</span></span>
              <Button kind="quiet" small label={`Remove ${id} from ${label}`} onPress={() => { onChange(value.filter((other) => other !== id)); input.current?.focus() }}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : null}
      <input {...field} ref={input} className="of-input" type="search" placeholder="Search by title or number" autoComplete="off" value={text} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true) }} />
      {open ? (
        <div className="found" role="group" aria-label={`${label}, found`} onMouseDown={(e) => e.preventDefault()}>
          {list.map((r) => (
            <button key={r.id} type="button" onClick={() => pick(r.id, r.title)}><span>{r.title || r.id}</span><span className="id">{r.id}</span></button>
          ))}
          {found.error ? <p role="alert">Could not search. {found.error.message}</p> : null}
          {!list.length && !found.error ? <p role="status">{found.loading ? "Searching." : "Nothing matches."}</p> : null}
        </div>
      ) : null}
    </div>
  )
}
