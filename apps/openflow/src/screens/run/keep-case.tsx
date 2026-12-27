// Keeping the step of a run as a case of an evaluation: what goes into the file is shown first, and can be left out.
import { useRef, useState } from "react"
import type { FlowNode, Json, RunState } from "../../../../../src/flow/types.ts"
import type { CaseDraftPayload } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useGesture } from "../../api/use-gesture.ts"
import { useResource } from "../../api/use-resource.ts"
import { plainName } from "../../data/format.ts"
import { Fold } from "../../data/fold"
import { Value } from "../../data/value"
import { useDebounced } from "../../records/link-picker"
import { Loading } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Field, Input, Switch } from "../../ui/field"
import { Select } from "../../ui/select"
import { Text, TextLink } from "../../ui/text"
import { caseHref, casePath, checkText, nameError, parts } from "../model/keep-case.ts"
import "../../styles/runs/keep-case.css"

type Agent = Extract<FlowNode, { type: "agent" }>

function Holds({ run, draft, first, omit, onOmit }: { run: RunState; draft: CaseDraftPayload; first: CaseDraftPayload; omit: string[]; onOmit: (name: string, out: boolean) => void }) {
  const all = parts(first)
  const inputName = (name: string) => run.def.inputs[name]?.title ?? plainName(name)
  const stepName = (id: string) => run.def.nodes.find((n) => n.id === id)?.title ?? plainName(id)
  const personal = first.left_out.map(inputName)
  return (
    <>
      <section>
        <h3>What the model is given again</h3>
        {all.length ? (
          <ul className="of-keep">
            {all.map(({ name, what, value }) => (
              <li key={`${what} ${name}`} className={omit.includes(name) ? "out" : undefined}>
                <Switch label={what === "input" ? inputName(name) : `The answer of ${stepName(name)}`} checked={!omit.includes(name)} onChange={(on) => onOmit(name, !on)} />
                {omit.includes(name) ? null : <Fold height={96}><Value value={value as Json} label={name} /></Fold>}
              </li>
            ))}
          </ul>
        ) : <p className="of-note">Nothing: this step had no inputs and no earlier steps.</p>}
        {personal.length ? <p>Left out because {personal.length === 1 ? "it is" : "they are"} about a person: {personal.join(", ")}.</p> : null}
        <p className="of-note">The file goes into git with the project. What a model wrote about a person in other words is not found, so read it.</p>
      </section>
      <section>
        <h3>What a good answer has to meet</h3>
        <ul className="of-keep-checks">{draft.holds.checks.map((check) => <li key={checkText(check)}>{typeof check === "string" ? <code>{check}</code> : checkText(check)}</li>)}</ul>
        <p className="of-note">{draft.verified ? `From what a person corrected: ${draft.corrected.join(", ")}.` : "Nobody corrected this answer, so these only repeat what the model said. Change them in the file if the answer was wrong."}</p>
      </section>
    </>
  )
}

function Body({ run, node, onClose }: { run: RunState; node: Agent; onClose: () => void }) {
  const flow = useFlow()
  const { send, busy, error } = useGesture()
  const [omit, setOmit] = useState<string[]>([])
  /** The chosen evaluation; undefined until the person chooses. */
  const [into, setInto] = useState<string>()
  const [fresh, setFresh] = useState<string>()
  const [saved, setSaved] = useState<string>()
  const typed = useDebounced(fresh, 300)
  const name = into || typed || ""
  const found = useResource<CaseDraftPayload>(flow.client, name && nameError(name) ? null : casePath(run.id, node.id, name, omit), "")
  // The first answer has everything; the last one stays up while the next is read, or when it is refused.
  const first = useRef<CaseDraftPayload>(undefined)
  const last = useRef<CaseDraftPayload>(undefined)
  if (found.data) { last.current = found.data; if (!omit.length) first.current ??= found.data }
  const draft = found.data ?? last.current
  if (!draft || !first.current) return found.error ? <><Text alert>{found.error.message}</Text><div className="of-rec-actions"><Button onPress={onClose}>Close</Button></div></> : <Loading lines={5} />
  if (saved !== undefined) {
    return (
      <>
        <p role="status">{saved ? <>Kept in <TextLink href={caseHref(saved)}>{saved}</TextLink>. Run it there with several models to compare them.</> : "Queued. It is kept as soon as a host is running."}</p>
        <div className="of-rec-actions"><Button kind="primary" onPress={onClose}>Close</Button></div>
      </>
    )
  }
  const { evals } = draft
  const usual = first.current.name
  const chosen = into ?? (evals.includes(usual) ? usual : evals[0] ?? "")
  const naming = !chosen
  const wanted = chosen || (fresh ?? usual)
  const wrong = naming ? nameError(wanted) : ""
  const ready = Boolean(found.data) && !found.loading && (fresh === undefined || typed === fresh)
  const keep = async () => {
    const sent = await send({ type: "eval_add", run: run.id, node: node.id, eval: wanted, ...(omit.length ? { omit } : {}) }, `Kept as a test case in ${wanted}.`)
    if (sent) setSaved(sent.queued ? "" : wanted)
  }
  return (
    <>
      <p>An evaluation gives the same case to several models or prompts, and counts which ones meet it.</p>
      {evals.length ? <Field label="Evaluation"><Select value={chosen} options={[...evals.map((one) => ({ value: one, label: one })), { value: "", label: "A new one" }]} onChange={(next) => { setInto(next); setFresh(next ? undefined : `${run.flow}-${node.id}-2`) }} /></Field> : null}
      {naming ? <Field label="Name of the new evaluation" error={wrong || undefined}><Input mono value={wanted} onChange={(next) => { setInto(""); setFresh(next) }} /></Field> : null}
      <Holds run={run} draft={draft} first={first.current} omit={omit} onOmit={(one, out) => setOmit(out ? [...omit, one] : omit.filter((other) => other !== one))} />
      {found.error ? <Text tone="failed" alert>{found.error.message}</Text> : null}
      {error ? <Text tone="failed" alert>{error}</Text> : null}
      {flow.blocked ? <p className="of-note">{flow.blocked}</p> : null}
      <div className="of-rec-actions">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy === "eval_add"} disabled={!ready || Boolean(wrong || flow.blocked)} onPress={() => { void keep() }}>Keep this case</Button>
      </div>
    </>
  )
}

export function KeepCase({ run, node }: { run: RunState; node: Agent }) {
  const flow = useFlow()
  const [open, setOpen] = useState(false)
  return (
    <section>
      <Button disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => setOpen(true)}>Keep as a test case</Button>
      <Text size={12} tone="ink2">To compare models or prompts on it later.</Text>
      <Dialog open={open} onClose={() => setOpen(false)} title="Keep this step as a test case" testID="keep-case" wide>
        <div className="of-keep-body">{open ? <Body run={run} node={node} onClose={() => setOpen(false)} /> : null}</div>
      </Dialog>
    </section>
  )
}
