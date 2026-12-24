// Starting an evaluation: what to try, what it would cost, and the limit the person agrees to. Nothing is spent before that.
import { useState } from "react"
import type { EvalPayload, EvalPlanPayload, EvalProgress } from "../../../../../src/flow/web/contract.ts"
import { query, type ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { DataTable } from "../../data/table"
import { useDebounced } from "../../records/link-picker"
import { Loading } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Field, Input, Switch } from "../../ui/field"
import { Text } from "../../ui/text"
import { Meter } from "../kit/meter"
import { costText, reasonText } from "./evals.ts"
import { agreed, pickedOf, planText, progressText, type Choices } from "./plan.ts"

function Form({ payload, onClose }: { payload: EvalPayload; onClose: () => void }) {
  const flow = useFlow()
  const file: Choices = { models: (payload.models ?? []).join(", "), prompts: (payload.prompts ?? []).join(", "), repeat: String(payload.repeat ?? 1) }
  const [choices, setChoices] = useState(file)
  const [limit, setLimit] = useState("")
  const [unpriced, setUnpriced] = useState(false)
  const [round, setRound] = useState(0)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState("")
  const settled = useDebounced(choices, 400)
  const picked = pickedOf(settled, file)
  const found = useResource<EvalPlanPayload>(flow.client, `/evals/${encodeURIComponent(payload.name)}/plan${query({ models: picked.models?.join(","), prompts: picked.prompts?.join(","), repeat: picked.repeat })}`, String(round))
  // A plan of other choices than the ones on screen is not what the person would agree to.
  const plan = settled === choices && !found.error ? found.data : undefined
  const yes = agreed(plan, limit, unpriced)
  const set = (change: Partial<Choices>) => { setChoices({ ...choices, ...change }); setUnpriced(false); setRefused("") }
  const start = async () => {
    if (!plan || yes.limit === undefined) return
    setBusy(true)
    setRefused("")
    try {
      await flow.client.gesture({ type: "eval", name: payload.name, ...picked, max_cost_usd: yes.limit, ...(plan.total.unpriced_calls ? { allow_unpriced: true } : {}), plan: plan.hash })
      flow.say(`Started ${payload.name}.`)
      flow.refresh()
      onClose()
    } catch (problem) {
      const failed = problem as ApiError
      if (failed.code === "plan_changed") { setRound((n) => n + 1); setUnpriced(false) }
      setRefused([failed.message, failed.next].filter(Boolean).join(" "))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="of-stack" style={{ gap: 16 }}>
      <Field label="Models" hint="Separate with commas. Empty uses what the evaluation says."><Input mono value={choices.models} onChange={(models) => set({ models })} /></Field>
      <div className="of-eval-when">
        <Field label="Prompts" hint="Files in .flows/prompts, separated by commas."><Input mono value={choices.prompts} onChange={(prompts) => set({ prompts })} /></Field>
        <Field label="Times each case is asked"><Input inputMode="numeric" value={choices.repeat} onChange={(repeat) => set({ repeat })} /></Field>
      </div>
      {found.error && settled === choices ? <Text size={13} tone="failed" alert>{reasonText(found.error.message)}</Text> : null}
      {!plan && !found.error ? <Loading /> : null}
      {plan ? (
        <div className="of-stack" style={{ gap: 8 }}>
          <p><b>{planText(plan)}</b></p>
          <DataTable label="Calls by model" columns={[{ title: "Model" }, { title: "Calls" }, { title: "Estimate" }]}
            rows={plan.calls.map((call) => ({ key: `${call.adapter}/${call.model ?? ""}`, cells: [call.model ?? `The default of ${call.adapter}`, String(call.calls), costText(call.cost_usd, call.unpriced_calls)], sort: [call.model ?? "", call.calls, call.unpriced_calls ? null : call.cost_usd] }))} />
          {plan.notes.map((note) => <p key={note} className="of-note">{reasonText(note)}.</p>)}
        </div>
      ) : null}
      <Field label="Stop when it has spent, in dollars" hint="It stops between two calls, so the last one can go a little over. Daily caps hold as well."><Input inputMode="decimal" value={limit} onChange={setLimit} /></Field>
      {plan?.total.unpriced_calls ? <Switch label={`Also make the ${plan.total.unpriced_calls} calls with no known price. The limit cannot count them.`} checked={unpriced} onChange={setUnpriced} /> : null}
      {refused ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
      <div className="of-actions">
        <Button kind="primary" busy={busy} disabled={yes.limit === undefined || Boolean(flow.blocked)} onPress={() => void start()}>{yes.limit === undefined ? "Start" : `Start, for up to ${costText(yes.limit, 0)}`}</Button>
        <Button onPress={onClose}>Cancel</Button>
        {yes.why ? <span className="of-note" role="status">{yes.why}</span> : null}
      </div>
    </div>
  )
}

export function StartEval({ payload }: { payload: EvalPayload }) {
  const flow = useFlow()
  const [open, setOpen] = useState(false)
  const no = flow.blocked || (flow.hostRunning ? "" : "No host is running. Start openflow up first.") || (payload.flow ? "" : "Fix its problems first.")
  if (payload.progress?.running) return null
  return (
    <>
      <Button kind="primary" small disabled={Boolean(no)} title={no || undefined} onPress={() => setOpen(true)}>Run this evaluation</Button>
      {no ? <span className="of-note">{no}</span> : null}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Run ${payload.name}`} wide>{open ? <Form payload={payload} onClose={() => setOpen(false)} /> : null}</Dialog>
    </>
  )
}

/** The one at work, and why the last one ended early when no result says it. */
export function EvalAtWork({ progress, told }: { progress: EvalProgress; told: boolean }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!progress.running) return progress.stopped && !told ? <p className="of-eval-stop" role="alert">The last one ended early: {progress.stopped}</p> : null
  const stop = async () => {
    setBusy(true)
    setError("")
    try { await flow.client.gesture({ type: "eval_stop", name: progress.name }) } catch (problem) { setError((problem as ApiError).message); setBusy(false) }
  }
  return (
    <section className="of-eval-work" aria-label="Evaluation at work">
      <p role="status"><b>At work.</b> {progressText(progress)}</p>
      <Meter share={progress.total ? progress.done / progress.total : 0} />
      {progress.by === "page" ? <div className="of-actions"><Button small busy={busy} disabled={Boolean(flow.blocked)} onPress={() => void stop()}>Stop</Button><span className="of-note">{busy ? "It stops after the call it is making." : "What it has so far is kept."}</span></div>
        : <p className="of-note">It was started in a terminal, and is stopped there.</p>}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
    </section>
  )
}
