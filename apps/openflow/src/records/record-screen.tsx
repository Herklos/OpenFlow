// /record?id=: one record, what it links to, what links to it and the runs that wrote it.
import { besideField } from "../forms/at-field.ts"
import { useEffect, useRef, useState } from "react"
import { Link, useLocalSearchParams, useRouter } from "expo-router"
import type { RecordFlow, RecordPayload, RecordRef } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useFlowTitles } from "../api/use-graphs.ts"
import { useResource } from "../api/use-resource.ts"
import { Section } from "../blocks/section"
import { useShell } from "../shell/context.ts"
import { recordsKey } from "../model/stream.ts"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { markdown } from "../ui/markdown.ts"
import { Menu } from "../ui/menu"
import { Select } from "../ui/select"
import { Status } from "../ui/status"
import { TextLink } from "../ui/text"
import { runHref } from "../views/model/screens.ts"
import { FieldValue } from "./field-value"
import { untouched } from "../model/inputs.ts"
import { errorFields, meanwhile, startDraft, updateGesture, type Draft, type Errors } from "./model/form.ts"
import { conflictText, fieldTitle, fieldValue, isBlank, kindTitle, orderedStatuses, recordHref, statusTitle } from "./model/records.ts"
import { Late } from "./late"
import { MergeDialog } from "./merge/merge-dialog"
import { ForgetDialog } from "../privacy/forget-dialog"
import { costOf, costText, durationOf, durationText } from "../data/cost.ts"
import { RecordProblems } from "./record-problems"
import { RecordForm } from "./record-form"
import { RecordHistory } from "./record-history"
import { useRecordGesture } from "./use-record-gesture.ts"
import "../styles/records/records.css"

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

/** Only what the person changed is sent, so a change to another field is never lost. */
function Conflict({ id, theirs, both, busy, onMine, onTheirs }: { id: string; theirs: string[]; both: string[]; busy: boolean; onMine: () => void; onTheirs: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }) }, [])
  const apart = theirs.length > 0 && !both.length
  return (
    <div ref={box} className="of-rec-conflict" role="alert">
      <p>Someone changed {theirs.length ? `${theirs.join(", ")} in ${id}` : id} meanwhile. Your changes are not saved yet.</p>
      {apart ? <p className="more">Saving yours keeps that change too.</p> : both.length ? <p className="more">You both changed {both.join(", ")}.</p> : null}
      <div>
        <Button busy={busy} onPress={onMine}>{apart ? "Save mine too" : "Keep mine"}</Button>
        <Button disabled={busy} onPress={onTheirs}>Drop my changes</Button>
      </div>
    </div>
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
  const change = (next: Draft) => { setErrors((last) => untouched(last, errorFields(draft), errorFields(next))); setDraft(next) }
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
    if (sent.conflict) return
    if (sent.field && Object.hasOwn(errorFields(draft), sent.field)) setErrors({ [sent.field]: besideField(sent.field, sent.message) })
    else setRefused(sent.message)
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
      <RecordForm kind={seen.kind} draft={draft} errors={errors} refs={payload.refs} onChange={change} />
      {conflict ? (
        <Conflict id={id} {...meanwhile(seen.kind, seen.record, payload.record, updateGesture(seen.kind, id, seen.draft, draft, "").gesture)} busy={busy} onMine={() => { void keepMine() }} onTheirs={onDone} />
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

function RecordPage({ payload, asked, error }: { payload: RecordPayload; /** The id in the address: one that was merged leads here. */ asked: string; error?: ApiError }) {
  const { record, kind, links: linked_from, refs, runs, flows } = payload
  const shell = useShell()
  const { blocked, locked } = useFlow()
  const titles = useFlowTitles()
  const flowOf = (name?: string) => name && (titles[name] ?? name)
  const router = useRouter()
  const send = useRecordGesture()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [forgetting, setForgetting] = useState(false)
  const [merging, setMerging] = useState(false)
  // A kind that holds personal data offers to forget, which also reaches runs, logs and indexes.
  const personal = Boolean(kind.keep_for_days) || Object.values(kind.fields).some((spec) => spec.personal)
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
  // A menu has room for what the flow does, not for how.
  const about = (f: RecordFlow) => f.description?.split(/(?<=[.!?])\s/)[0]
  const cost = (f: RecordFlow) => { const usual = costOf(f); const took = durationOf(f); return [usual && `${costText(usual)}.`, took && `${durationText(took)}.`].filter(Boolean).join(" ") || undefined }
  const start = (f: RecordFlow) => shell.run(f.name, { [f.input]: record.id })
  const named = Object.keys(kind.fields).filter((name) => name !== "title" && name !== "status")
  const blank = (name: string) => isBlank(fieldValue(record, name))
  const fields = named.filter((name) => !blank(name))
  const unset = named.filter(blank)
  return (
    <div className="of-page">
      <div className="of-column of-rec">
        {error ? <LoadError error={error} /> : null}
        <header>
          <TextLink href={list}>All {kindTitle(kind).toLowerCase()}</TextLink>
          <h1>{record.title || record.id}</h1>
          <p className="of-note">{record.id}. Changed {when(record.updated_at)} by {record.updated_by === "owner" ? "you" : /^r-/.test(record.updated_by) ? <>a run of <TextLink href={runHref(record.updated_by)}>{flowOf(runs.find((r) => r.id === record.updated_by)?.flow) ?? "a flow"}</TextLink></> : record.updated_by}.</p>
          {asked !== record.id ? <p className="of-note" role="status">{asked} was merged into this record.</p> : null}
          {editing ? null : (
            <div className="tools">
              <div className="status"><Select label="Status" value={shown} disabled={Boolean(blocked)} onChange={(value) => { void save(value) }} options={[...orderedStatuses(kind).map((s) => ({ value: s.id, label: statusTitle(kind, s.id) })), ...(kind.statuses.some((s) => s.id === shown) ? [] : [{ value: shown, label: statusTitle(kind, shown) }])]} /></div>
              {flows.length === 1 ? (
                <Button disabled={Boolean(blocked)} title={blocked || [flows[0]!.description, cost(flows[0]!)].filter(Boolean).join(" ")} onPress={() => start(flows[0]!)}>{flows[0]!.title ?? flows[0]!.name}</Button>
              ) : flows.length ? (
                <Menu label={`Start a flow with ${record.id}`} items={flows.map((f) => ({ label: f.title ?? f.name, hint: blocked || [about(f), cost(f)].filter(Boolean).join(" "), disabled: Boolean(blocked), onSelect: () => start(f) }))}>Start a flow</Menu>
              ) : null}
              <Button disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => { setRefused(""); setEditing(true) }}>Edit</Button>
              <Menu label={`More for ${record.id}`} items={[
                { label: "Merge with another", hint: locked || "When two records are the same one", disabled: Boolean(locked), onSelect: () => setMerging(true) },
                { label: "Delete", hint: blocked || undefined, disabled: Boolean(blocked), danger: true, onSelect: () => setAsking(true) },
                ...(personal ? [{ label: "Forget", hint: locked || "Take the person out of runs, logs and indexes too", disabled: Boolean(locked), danger: true, onSelect: () => setForgetting(true) }] : []),
              ]}>More</Menu>
            </div>
          )}
          {refused ? <p className="of-rec-error" role="alert">{refused}</p> : null}
          {editing ? null : <RecordProblems kind={kind} problems={payload.problems} one />}
        </header>
        {editing ? <RecordEdit payload={payload} onDone={() => setEditing(false)} /> : (
          <>
            {fields.length ? (
              <dl className="of-rec-fields">
                {fields.map((name) => <div key={name}><dt>{fieldTitle(kind, name)}</dt><dd><FieldValue kind={kind} name={name} value={fieldValue(record, name)} fields={record.fields} refs={refs} /><Late kind={kind} record={record} name={name} /></dd></div>)}
              </dl>
            ) : null}
            {unset.length ? <p className="of-note">Not set: {unset.map((name) => fieldTitle(kind, name)).join(", ")}.</p> : null}
            {record.body.trim() ? <div className="of-md of-rec-body">{markdown(record.body)}</div> : null}
          </>
        )}
        {linked_from.length ? <Section title="Linked from"><Related label="Linked from" items={linked_from.map((r) => ({ ...r, field: fieldTitle(kind, r.field) }))} /></Section> : null}
        <RecordHistory payload={payload} />
        {runs.length ? (
          <Section title="Runs">
            <ul className="of-list">
              {runs.map((run) => (
                <li key={run.id}>
                  <Link href={runHref(run.id)} className="of-rec-kind"><span className="title">{run.title ?? flowOf(run.flow)}</span><span className="sub">{run.title ? `${flowOf(run.flow)}, ` : ""}{when(run.created_at)}</span><span className="count"><Status status={run.status} /></span></Link>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
      <Dialog open={asking} onClose={() => setAsking(false)} title={`Delete ${record.id}, ${record.title}?`} testID="delete-record">
        <p>The record is removed from the project. Links to it will show it as missing.{personal ? " Runs, logs and its history keep what they hold about the person. Forget takes that too." : ""}</p>
        <div className="of-rec-actions">
          <Button kind="quiet" onPress={() => setAsking(false)}>Cancel</Button>
          <Button kind="danger" busy={busy === "delete"} onPress={() => { void remove() }}>Delete {record.id}</Button>
        </div>
      </Dialog>
      <MergeDialog id={merging ? record.id : undefined} kind={kind} onClose={() => setMerging(false)} onDone={(keep) => { setMerging(false); if (keep !== record.id) router.replace(recordHref(keep)) }} />
      <ForgetDialog id={forgetting ? record.id : undefined} title={record.title} kind={kind} onClose={() => setForgetting(false)} onDone={() => router.push(list)} />
    </div>
  )
}

export function RecordScreen() {
  const flow = useFlow()
  const { id = "" } = useLocalSearchParams<{ id?: string }>()
  const found = useResource<RecordPayload>(flow.client, id ? `/records/${encodeURIComponent(id)}` : null, recordsKey(flow.live))
  if (found.data) return <RecordPage key={id} asked={id} payload={found.data} error={found.error} />
  return (
    <div className="of-page">
      <div className="of-column">
        {found.error ? <><LoadError error={found.error} /><TextLink href="/records">See all records</TextLink></> : id ? <Loading /> : <TextLink href="/records">Pick a record</TextLink>}
      </div>
    </div>
  )
}
