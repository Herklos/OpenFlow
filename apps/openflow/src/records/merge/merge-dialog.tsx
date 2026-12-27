// Merging two records of a kind: pick the other one, see field by field what stays, then confirm just that.
import { useState } from "react"
import type { KindDef } from "../../../../../src/flow/types.ts"
import type { MergePlanPayload, RecordPayload } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { plural } from "../../model/format.ts"
import { Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Field } from "../../ui/field"
import { TextLink } from "../../ui/text"
import { FieldValue } from "../field-value"
import { LinkPicker } from "../link-picker"
import { kindWord, recordHref, statusTitle, type Refs } from "../model/records.ts"
import { compare, type Row } from "./model.ts"
import "../../styles/records/merge.css"

const nameOf = ({ id, title }: { id: string; title: string }) => (title && title !== id ? title : id)

function Value({ kind, name, value, refs }: { kind: KindDef; name: string; value: Row["stays"]; refs: Refs }) {
  if (name === "status") return <>{statusTitle(kind, String(value))}</>
  if (name === "title" || name === "body") return <span className="text">{String(value)}</span>
  return <FieldValue kind={kind} name={name} value={value} refs={refs} />
}

function Plan({ plan, kind, refs }: { plan: MergePlanPayload; kind: KindDef; refs: Refs }) {
  const { rows, agreed } = compare(plan, kind)
  const { keep, gone } = plan
  return (
    <>
      {rows.length ? (
        <table className="of-merge">
          <thead><tr><td /><th scope="col">Stays</th><th scope="col">Goes to the history</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.title}</th>
                <td data-label="Stays"><Value kind={kind} name={row.name} value={row.stays} refs={refs} />{row.taken ? <span className="from">from {gone.id}</span> : null}</td>
                <td data-label="Goes to the history" className={row.goes === undefined ? "none" : undefined}>{row.goes === undefined ? null : <Value kind={kind} name={row.name} value={row.goes} refs={refs} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {agreed.length ? <p className="of-note">The same in both: {agreed.join(", ")}.</p> : null}
      <ul className="of-merge-after">
        {plan.links.length ? <li>{plural(plan.links.length, "link")} to {gone.id} will lead to {keep.id}, from {plan.links.map((l, i) => <span key={`${l.id} ${l.field}`}>{i ? ", " : ""}<TextLink href={recordHref(l.id)}>{l.id}</TextLink></span>)}.</li> : null}
        {plan.history ? <li>{plural(plan.history, "entry", "entries")} of the history of {gone.id} {plan.history === 1 ? "moves" : "move"} over.</li> : null}
        <li>{gone.id} is removed. Opening it leads to {keep.id}.</li>
        <li>A merge can not be undone. What {gone.id} held stays in the history of {keep.id}.</li>
      </ul>
    </>
  )
}

function Body({ first, second, kind, onClose, onDone, onDistinct }: { onDistinct?: () => void; first: string; second?: string; kind: KindDef; onClose: () => void; onDone: (keep: string) => void }) {
  const flow = useFlow()
  const [pair, setPair] = useState({ keep: first, gone: second ?? "" })
  const { keep, gone } = pair
  const [look, setLook] = useState(0)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState("")
  const [left, setLeft] = useState<string[]>([])
  const at = (id: string) => (id ? `/records/${encodeURIComponent(id)}` : null)
  const found = useResource<MergePlanPayload>(flow.client, gone ? `${at(keep)}/merge?with=${encodeURIComponent(gone)}` : null, String(look))
  // The plan names linked records by id only: the records say what those are called.
  const a = useResource<RecordPayload>(flow.client, at(keep), "")
  const b = useResource<RecordPayload>(flow.client, at(gone), "")
  const plan = found.data
  const merge = async () => {
    setBusy(true)
    setRefused("")
    try {
      const sent = await flow.client.gesture({ type: "merge", keep, gone, plan: plan!.plan })
      flow.say(sent.queued ? "Queued. It applies when a host is running." : `Merged ${gone} into ${keep}.`)
      flow.refresh()
      const kept = (sent.data as { left?: string[] } | undefined)?.left ?? []
      if (kept.length) return setLeft(kept)
      onDone(keep)
    } catch (problem) {
      const { code, message } = problem as ApiError
      setRefused(code === "plan_changed" ? "One of the two has changed since you opened this. Nothing was merged. The list above is new: look at it again." : `Nothing was merged. ${message}`)
      if (code === "plan_changed") setLook((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  if (left.length) {
    return (
      <div className="of-stack" style={{ gap: 16 }}>
        <p role="alert"><b>{gone} was merged into {keep}, but some links could not be changed.</b> They still name {gone}, which leads to {keep}.</p>
        <ul>{left.map((line) => <li key={line}>{line}</li>)}</ul>
        <div className="of-rec-actions"><Button kind="primary" onPress={() => onDone(keep)}>Open {keep}</Button></div>
      </div>
    )
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      {plan ? (
        <div className="of-merge-pair">
          <p><b>{nameOf(plan.keep)}</b> <span className="id">{keep}</span> stays, and takes in <b>{nameOf(plan.gone)}</b> <span className="id">{gone}</span>.</p>
          <Button small disabled={busy} onPress={() => { setRefused(""); setPair({ keep: gone, gone: keep }) }}>Keep {gone} instead</Button>
        </div>
      ) : null}
      {second ? null : (
        <Field label={`The other ${kindWord(kind.name)}`} hint={gone ? undefined : `The one that is the same as ${keep}`}>
          <LinkPicker kind={kind.name} label={`The other ${kindWord(kind.name)}`} value={gone && gone !== first ? [gone] : keep !== first ? [keep] : []} refs={{}} where={`record.id != ${JSON.stringify(first)}`} onChange={([id]) => { setRefused(""); setPair({ keep: first, gone: id ?? "" }) }} />
        </Field>
      )}
      {found.error ? <LoadError error={found.error} /> : null}
      {gone && !plan && !found.error ? <Loading lines={5} /> : null}
      {plan ? <Plan plan={plan} kind={kind} refs={{ ...b.data?.refs, ...a.data?.refs }} /> : null}
      {refused ? <p className="of-rec-error" role="alert">{refused}</p> : null}
      {flow.blocked ? <p className="of-note">{flow.blocked}</p> : null}
      <div className="of-rec-actions">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        {onDistinct ? <Button disabled={busy || Boolean(flow.blocked)} onPress={onDistinct}>Not the same</Button> : null}
        {gone ? <Button kind="danger" busy={busy} disabled={!plan || found.loading || Boolean(flow.blocked)} onPress={() => { void merge() }}>Merge {gone} into {keep}</Button> : null}
      </div>
    </div>
  )
}

export function MergeDialog({ id, other, kind, onClose, onDone, onDistinct }: { /** Says that the two are not one, where that was asked. */ onDistinct?: () => void; /** Nothing is open without one. */ id?: string; /** Known already, such as a possible duplicate. */ other?: string; kind: KindDef; onClose: () => void; onDone: (keep: string) => void }) {
  return (
    <Dialog open={Boolean(id)} onClose={onClose} title={`Merge two ${(kind.title ?? kindWord(kind.name)).toLowerCase()}`} testID="merge" wide>
      {id ? <Body key={`${id} ${other}`} first={id} second={other} kind={kind} onClose={onClose} onDone={onDone} onDistinct={onDistinct} /> : null}
    </Dialog>
  )
}
