// Forgetting a record: everything it would take is shown first, and only that is taken.
import { useState } from "react"
import type { ForgetPlanPayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useFlowTitles } from "../api/use-graphs.ts"
import { useResource } from "../api/use-resource.ts"
import { plural } from "../model/format.ts"
import { fieldTitle, recordHref } from "../records/model/records.ts"
import type { KindDef } from "../../../../src/flow/types.ts"
import { Disclosure } from "../settings/kit/disclosure"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Switch } from "../ui/field"
import { TextLink } from "../ui/text"
import { runHref } from "../views/model/screens.ts"
import { caseCount, foundBy, goes, linksOf, recordOf } from "./model.ts"
import "../styles/privacy.css"

/** Long lists are folded, so what is asked stays in sight. */
const SHORT = 4

function Files({ label, paths }: { label: string; paths: string[] }) {
  const list = <ul className="of-forget-files" aria-label={label}>{paths.map((path) => { const id = recordOf(path); return <li key={path}>{id && !path.endsWith(".jsonl") ? <TextLink href={recordHref(id)}>{id}</TextLink> : <code>{path}</code>}</li> })}</ul>
  return paths.length > SHORT ? <Disclosure summary={plural(paths.length, "file")}>{list}</Disclosure> : list
}

function Runs({ plan }: { plan: ForgetPlanPayload }) {
  const titles = useFlowTitles()
  const list = (
    <ul className="of-forget-runs" aria-label="Runs">
      {plan.runs.map((run) => (
        <li key={run.id}><TextLink href={runHref(run.id)}>{titles[run.flow] ?? run.flow}</TextLink> <code>{run.id}</code>{run.going ? <b> Not finished</b> : null}{run.damaged ? <b> Damaged</b> : null}{run.sent ? <span> It sent something outside.</span> : null}</li>
      ))}
    </ul>
  )
  return plan.runs.length > SHORT ? <Disclosure summary={plural(plan.runs.length, "run")}>{list}</Disclosure> : list
}

function Plan({ plan, kind, cases, onCases }: { plan: ForgetPlanPayload; kind?: KindDef; cases: boolean; onCases: (on: boolean) => void }) {
  const titleOf = (name: string) => (kind ? fieldTitle(kind, name) : name)
  const { cleared, stuck } = linksOf(plan)
  const held = caseCount(plan)
  return (
    <div className="of-forget">
      <section>
        <h3>Removed for good</h3>
        <ul>{goes(plan).map((line) => <li key={line}>{line}</li>)}</ul>
        {plan.runs.length ? <><p>What {plan.runs.length === 1 ? "one run" : plural(plan.runs.length, "run")} read, wrote and answered. Times, choices and costs stay.</p><Runs plan={plan} /></> : null}
        {cleared.length ? <p>The links to it from {cleared.map((l, i) => <span key={`${l.id} ${l.field}`}>{i ? ", " : ""}<TextLink href={recordHref(l.id)}>{l.id}</TextLink></span>)}.</p> : null}
      </section>
      {held ? (
        <section>
          <h3>Kept unless you say so</h3>
          <Switch checked={cases} onChange={onCases} label={`Also take out ${plural(held, "evaluation case")}`} />
          <Files label="Files of cases" paths={plan.cases.map((c) => c.path)} />
        </section>
      ) : null}
      {plan.kept.length || stuck.length ? (
        <section>
          <h3>Left for you to look at</h3>
          {plan.kept.length ? <><p>These mention the person or were given to an agent. They are not changed.</p><Files label="Files left as they are" paths={plan.kept.map((f) => f.path)} /></> : null}
          {stuck.length ? <p>{stuck.map((l) => l.id).join(", ")} must have a link, so {stuck.length === 1 ? "it keeps" : "they keep"} the id.</p> : null}
        </section>
      ) : null}
      <section>
        <h3>Out of reach</h3>
        <ul>{plan.unreachable.map((line) => <li key={line}>{line[0]!.toUpperCase() + line.slice(1).replace(/`/g, "")}</li>)}</ul>
        {plan.tracked ? <p>The records of this project are in git, so earlier versions of this one stay in its history.</p> : null}
      </section>
      <p className="of-note">Found by {foundBy(plan, titleOf)}.{plan.short.length ? ` Too short to search for: ${plan.short.map(titleOf).join(", ")}.` : ""} What a model wrote about the person in other words is not found.</p>
    </div>
  )
}

function Body({ id, kind, onClose, onDone }: { id: string; kind?: KindDef; onClose: () => void; onDone: () => void }) {
  const flow = useFlow()
  const [look, setLook] = useState(0)
  const found = useResource<ForgetPlanPayload>(flow.client, `/records/${encodeURIComponent(id)}/forget`, String(look))
  const [cases, setCases] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState("")
  const plan = found.data
  const forget = async () => {
    setBusy(true)
    setRefused("")
    try {
      const sent = await flow.client.gesture({ type: "forget", id, plan: plan!.plan, ...(cases ? { cases } : {}) })
      flow.say(sent.queued ? "Queued. It applies when a host is running." : `Forgot ${id}.`)
      flow.refresh()
      onDone()
    } catch (problem) {
      const { code, message } = problem as ApiError
      setBusy(false)
      setRefused(code === "plan_changed" ? "What it would take has changed since you opened this. Nothing was removed. The list above is new: look at it again." : `Nothing was removed. ${message}`)
      if (code === "plan_changed" || code === "run_going") setLook((n) => n + 1)
    }
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      {found.error ? <LoadError error={found.error} /> : null}
      {!plan && !found.error ? <Loading lines={5} /> : null}
      {plan?.blocked ? (
        <div className="of-forget">
          <p role="alert"><b>It can not be forgotten yet.</b> {plan.runs.some((r) => r.going) ? "These runs hold it and are not finished. Answer or cancel them first." : plan.blocked}</p>
          <Runs plan={{ ...plan, runs: plan.runs.filter((r) => r.going || r.damaged) }} />
        </div>
      ) : plan ? <Plan plan={plan} kind={kind} cases={cases} onCases={setCases} /> : null}
      {refused ? <p className="of-rec-error" role="alert">{refused}</p> : null}
      <div className="of-rec-actions">
        <Button kind="quiet" onPress={onClose}>{plan?.blocked ? "Close" : "Cancel"}</Button>
        {plan?.blocked ? <Button onPress={() => setLook((n) => n + 1)}>Look again</Button>
          : <Button kind="danger" busy={busy} disabled={!plan || found.loading || Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => { void forget() }}>Forget {id}</Button>}
      </div>
    </div>
  )
}

export function ForgetDialog({ id, title, kind, onClose, onDone }: { /** Nothing is open without one. */ id?: string; title?: string; kind?: KindDef; onClose: () => void; onDone: () => void }) {
  return (
    <Dialog open={Boolean(id)} onClose={onClose} title={`Forget ${id ?? ""}${title && title !== id ? `, ${title}` : ""}?`} testID="forget" wide>
      {id ? <Body key={id} id={id} kind={kind} onClose={onClose} onDone={onDone} /> : null}
    </Dialog>
  )
}
