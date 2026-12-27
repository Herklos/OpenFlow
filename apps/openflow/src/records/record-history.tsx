// On the page of a record: a box for a note, and one list of notes and changes, newest first.
import { useState } from "react"
import type { RecordHistoryItem, RecordPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useFlowTitles } from "../api/use-graphs.ts"
import { Section } from "../blocks/section"
import { dateText } from "../data/format.ts"
import { Button } from "../ui/button"
import { Field, TextArea } from "../ui/field"
import { markdown } from "../ui/markdown.ts"
import { TextLink } from "../ui/text"
import { runHref } from "../views/model/screens.ts"
import { entrySentences, HISTORY_FIRST } from "./model/history.ts"
import { useRecordGesture } from "./use-record-gesture.ts"
import "../styles/records/record-history.css"

function AddNote({ kind, id }: { kind: string; id: string }) {
  const { blocked } = useFlow()
  const send = useRecordGesture()
  const [text, setText] = useState("")
  const [refused, setRefused] = useState("")
  const [busy, setBusy] = useState(false)
  const empty = !text.trim()
  const add = async () => {
    if (empty || busy || blocked) return
    setBusy(true)
    setRefused("")
    const sent = await send({ type: "record", action: "note", kind, id, text }, `Added a note to ${id}.`)
    setBusy(false)
    if (sent.ok) setText("")
    else setRefused(sent.message.replace(/^./, (first) => first.toUpperCase()))
  }
  return (
    <div className="of-hist-add" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void add() }}>
      <Field label="Add a note">
        <TextArea value={text} rows={3} readOnly={busy} disabled={Boolean(blocked)} onChange={(value) => { setText(value); setRefused("") }} />
      </Field>
      {refused ? <p className="of-rec-error" role="alert">The note was not added. {refused}</p> : null}
      {blocked ? <p className="of-note">{blocked}</p> : null}
      <Button busy={busy} disabled={empty || Boolean(blocked)} onPress={() => { void add() }}>Add note</Button>
    </div>
  )
}

export function RecordHistory({ payload }: { payload: RecordPayload }) {
  const { record, kind, refs, history, history_total } = payload
  const titles = useFlowTitles()
  const [all, setAll] = useState(false)
  const shown = all ? history : history.slice(0, HISTORY_FIRST)
  const who = ({ by, flow }: RecordHistoryItem) => {
    if (by === "owner") return "You"
    if (flow) return <TextLink href={runHref(by)}>{titles[flow] ?? flow}</TextLink>
    return /^r-/.test(by) ? "A run" : by
  }
  return (
    <Section title="Notes and history">
      <div className="of-hist">
        <AddNote kind={record.kind} id={record.id} />
        {shown.length ? (
          <ol className="of-list" aria-label="Notes and history">
            {shown.map((entry, i) => (
              // Counted from the oldest, so that an entry keeps its key when a new one arrives.
              <li key={history_total - i}>
                <p className="of-hist-meta">{entry.by ? <>{who(entry)}, </> : null}<time dateTime={entry.at}>{dateText(entry.at, "datetime") ?? entry.at}</time>{entry.from ? `, on ${entry.from}` : null}</p>
                {entrySentences(kind, entry, refs).map((sentence) => <p key={sentence}>{sentence}</p>)}
                {entry.text === undefined ? null : <div className="of-md">{markdown(entry.text)}</div>}
              </li>
            ))}
          </ol>
        ) : null}
        {!all && history.length > HISTORY_FIRST ? <Button onPress={() => setAll(true)}>Show all</Button> : null}
        {all && history_total > history.length ? <p className="of-note">These are the newest {history.length} of {history_total}. All of them: <code>openflow record log {record.id}</code></p> : null}
      </div>
    </Section>
  )
}
