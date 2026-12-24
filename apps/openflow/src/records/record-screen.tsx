// /record?id=: one record, what it links to, what links to it and the runs that wrote it.
import { useState } from "react"
import { Link, useLocalSearchParams, useRouter } from "expo-router"
import type { RecordPayload, RecordRef } from "../../../../src/flow/web/contract-records.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { Section } from "../blocks/section"
import { recordsKey } from "../model/stream.ts"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { markdown } from "../ui/markdown.ts"
import { Select } from "../ui/select"
import { Status } from "../ui/status"
import { TextLink } from "../ui/text"
import { runHref } from "../views/model/screens.ts"
import { FieldValue } from "./field-value"
import { startDraft, updateGesture, type Errors } from "./model/form.ts"
import { conflictText, fieldTitle, fieldValue, kindTitle, orderedStatuses, recordHref, statusTitle } from "./model/records.ts"
import { RecordForm } from "./record-form"
import { useRecordGesture } from "./use-record-gesture.ts"
import "../styles/records.css"

function Related({ label, items }: { label: string; items: (RecordRef & { field: string })[] }) {
  return (
    <ul className="of-list" aria-label={label}>
      {items.map((ref) => (
        <li key={`${ref.field} ${ref.id}`}>
          {ref.missing ? (
            <div className="of-rec-kind"><span className="title">{ref.id} (missing)</span><span className="sub">{ref.field}</span></div>
          ) : (
            <Link href={recordHref(ref.id)} className="of-rec-kind"><span className="title">{ref.title ?? ref.id}</span><span className="sub">{ref.field}</span><span className="count">{ref.id}</span></Link>
          )}
        </li>
      ))}
    </ul>
  )
}

/** A save that meets a newer file asks which version stays. */
function RecordEdit({ payload, onDone }: { payload: RecordPayload; onDone: () => void }) {
  const flow = useFlow()
  const send = useRecordGesture()
  // What the person saw when they pressed Edit: the live record moves under the form.
  const [seen] = useState(() => ({ kind: payload.kind, record: payload.record, draft: startDraft(payload.kind, payload.record) }))
  const [draft, setDraft] = useState(seen.draft)
  const [errors, setErrors] = useState<Errors>({})
  const [refused, setRefused] = useState("")
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const { id } = seen.record
  const save = async (base: string) => {
    const made = updateGesture(seen.kind, id, seen.draft, draft, base)
    setErrors(made.errors)
    if (Object.keys(made.errors).length) return
    if (!made.gesture) return onDone()
    setBusy(true)
    setRefused("")
    const sent = await send(made.gesture, `Saved ${id}.`)
    setBusy(false)
    if (sent.ok) return onDone()
    setConflict(sent.conflict)
    if (!sent.conflict) setRefused(sent.message)
  }
  const keepMine = async () => {
    setBusy(true)
    try {
      const now = await flow.client.get<RecordPayload>(`/records/${encodeURIComponent(id)}`)
      await save(now.record.hash)
    } catch (problem) {
      setRefused((problem as ApiError).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      <RecordForm kind={seen.kind} draft={draft} errors={errors} refs={payload.links} onChange={setDraft} />
      {conflict ? (
        <div className="of-rec-conflict" role="alert">
          <p>Someone changed {id} meanwhile. Your changes are not saved yet.</p>
          <div>
            <Button busy={busy} onPress={() => { void keepMine() }}>Keep my version</Button>
            <Button disabled={busy} onPress={onDone}>Use the other version</Button>
          </div>
        </div>
      ) : null}
      {refused ? <p className="of-rec-error" role="alert">{id} was not saved. {refused}</p> : null}
      {flow.blocked ? <p className="of-note">{flow.blocked}</p> : null}
      {conflict ? null : (
        <div className="of-rec-actions">
          <Button kind="quiet" onPress={onDone}>Cancel</Button>
          <Button kind="primary" busy={busy} disabled={Boolean(flow.blocked)} onPress={() => { void save(seen.record.hash) }}>Save</Button>
        </div>
      )}
    </div>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })

function RecordPage({ payload, error }: { payload: RecordPayload; error?: ApiError }) {
  const { record, kind, links, linked_from, runs } = payload
  const { blocked } = useFlow()
  const router = useRouter()
  const send = useRecordGesture()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState("")
  const [refused, setRefused] = useState("")
  const [status, setStatus] = useState<{ base: string; value: string }>()
  const shown = status && status.base === record.hash ? status.value : record.status
  const list = `/records?kind=${encodeURIComponent(record.kind)}` as const
  const save = async (value: string) => {
    setRefused("")
    setStatus({ base: record.hash, value })
    const sent = await send({ type: "record", action: "update", kind: record.kind, id: record.id, status: value, base: record.hash }, `Saved ${record.id} as ${statusTitle(kind, value)}.`)
    if (sent.ok) return
    setStatus(undefined)
    setRefused(sent.conflict ? conflictText(record.id) : `The status was not saved. ${sent.message}`)
  }
  const remove = async () => {
    setBusy("delete")
    setRefused("")
    const sent = await send({ type: "record", action: "delete", kind: record.kind, id: record.id, base: record.hash }, `Deleted ${record.id}.`)
    setBusy("")
    setAsking(false)
    if (sent.ok) return router.push(list)
    setRefused(sent.conflict ? conflictText(record.id) : `${record.id} was not deleted. ${sent.message}`)
  }
  const fields = Object.keys(kind.fields).filter((name) => name !== "title" && name !== "status")
  return (
    <div className="of-page">
      <div className="of-column of-rec">
        {error ? <LoadError error={error} /> : null}
        <header>
          <TextLink href={list}>All {kindTitle(kind).toLowerCase()}</TextLink>
          <h1>{record.title || record.id}</h1>
          <p className="of-note">{record.id}. Changed {when(record.updated_at)} by {record.updated_by === "owner" ? "you" : /^r-/.test(record.updated_by) ? <>a run of <TextLink href={runHref(record.updated_by)}>{runs.find((r) => r.run === record.updated_by)?.title ?? "a flow"}</TextLink></> : record.updated_by}.</p>
          {editing ? null : (
            <div className="tools">
              <div className="status"><Select label="Status" value={shown} disabled={Boolean(blocked)} onChange={(value) => { void save(value) }} options={[...orderedStatuses(kind).map((s) => ({ value: s.id, label: statusTitle(kind, s.id) })), ...(kind.statuses.some((s) => s.id === shown) ? [] : [{ value: shown, label: statusTitle(kind, shown) }])]} /></div>
              <Button disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => { setRefused(""); setEditing(true) }}>Edit</Button>
              <Button kind="danger" disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => setAsking(true)}>Delete</Button>
            </div>
          )}
          {refused ? <p className="of-rec-error" role="alert">{refused}</p> : null}
        </header>
        {editing ? <RecordEdit payload={payload} onDone={() => setEditing(false)} /> : (
          <>
            {fields.length ? (
              <dl className="of-rec-fields">
                {fields.map((name) => <div key={name}><dt>{fieldTitle(kind, name)}</dt><dd><FieldValue kind={kind} name={name} value={fieldValue(record, name)} refs={links} /></dd></div>)}
              </dl>
            ) : null}
            {record.body.trim() ? <div className="of-md of-rec-body">{markdown(record.body)}</div> : null}
          </>
        )}
        {linked_from.length ? <Section title="Linked from"><Related label="Linked from" items={linked_from.map((r) => ({ ...r, field: fieldTitle(kind, r.field) }))} /></Section> : null}
        {runs.length ? (
          <Section title="Runs">
            <ul className="of-list">
              {runs.map((run) => (
                <li key={run.run}>
                  <Link href={runHref(run.run)} className="of-rec-kind"><span className="title">{run.title ?? run.flow}</span><span className="sub">{when(run.at)}</span><span className="count"><Status status={run.status} /></span></Link>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
      <Dialog open={asking} onClose={() => setAsking(false)} title={`Delete ${record.id}, ${record.title}?`} testID="delete-record">
        <p>The record is removed from the project. Links to it will show it as missing.</p>
        <div className="of-rec-actions">
          <Button kind="quiet" onPress={() => setAsking(false)}>Cancel</Button>
          <Button kind="danger" busy={busy === "delete"} onPress={() => { void remove() }}>Delete {record.id}</Button>
        </div>
      </Dialog>
    </div>
  )
}

export function RecordScreen() {
  const flow = useFlow()
  const { id = "" } = useLocalSearchParams<{ id?: string }>()
  const found = useResource<RecordPayload>(flow.client, id ? `/records/${encodeURIComponent(id)}` : null, recordsKey(flow.live))
  if (found.data) return <RecordPage key={id} payload={found.data} error={found.error} />
  return (
    <div className="of-page">
      <div className="of-column">
        {found.error ? <><LoadError error={found.error} /><TextLink href="/records">See all records</TextLink></> : id ? <Loading /> : <TextLink href="/records">Pick a record</TextLink>}
      </div>
    </div>
  )
}
