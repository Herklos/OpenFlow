// An intake page: what it is for, its fields and one button. The reader may not know what a run is, so sending
// stays on this page and says so.
import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link } from "expo-router"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useNow } from "../api/use-now.ts"
import { atField } from "../forms/at-field.ts"
import { InputsForm } from "../forms/inputs-form"
import { ago } from "../model/format.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../model/inputs.ts"
import { Button } from "../ui/button"
import { markdown } from "../ui/markdown.ts"
import { Status } from "../ui/status"
import { runHref } from "./model/screens.ts"

type Form = Extract<ScreenPayload, { type: "form" }>

/** What became of the run that was started here, in words for who does not know what a run is. */
const STAGE: Partial<Record<Form["recent"][number]["status"], string>> = {
  succeeded: "It is done.", failed: "It stopped with an error. The people who look after this flow can see it.", cancelled: "It was cancelled.", paused: "It is on hold.",
}

function Intake({ screen, again }: { screen: Form; again: boolean }) {
  const { blocked } = useFlow()
  const { send, busy, error } = useGesture()
  const [values, setValues] = useState<FormValues>(() => initialForm(screen.inputs))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const change = (next: FormValues) => { setErrors((last) => untouched(last, values, next)); setValues(next) }
  const [sent, setSent] = useState<{ run?: string; queued: boolean } | null>(null)
  const [round, setRound] = useState(0)
  const done = useRef<HTMLDivElement>(null)
  const sending = useRef(false)
  useEffect(() => { if (sent) done.current?.focus() }, [sent])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (blocked || sending.current) return
    const result = coerceForm(screen.inputs, values)
    setErrors(result.errors)
    // The form itself moves focus to the first field with an error.
    if (Object.keys(result.errors).length) return
    sending.current = true
    const answer = await send({ type: "start", flow: screen.flow, inputs: result.inputs, trigger: "manual" }, "", atField(screen.inputs, setErrors))
    sending.current = false
    if (answer) setSent({ run: answer.run, queued: answer.queued })
  }
  const restart = () => {
    setValues(initialForm(screen.inputs))
    setSent(null)
    setRound((n) => n + 1)
  }
  if (sent) {
    const card = screen.recent.find((one) => one.run === sent.run)
    return (
      <div ref={done} className="of-sent" tabIndex={-1} role="status">
        <h3><Status status={sent.queued ? "queued" : "succeeded"} size={15} label={sent.queued ? "Queued" : "Sent"} /></h3>
        <p>{sent.queued ? "It starts as soon as a host is running." : (card && (card.waiting && card.status !== "paused" ? "It now waits for an answer from a person." : STAGE[card.status])) ?? "It is being worked on now."}</p>
        {sent.run ? <Link href={runHref(sent.run)} className="of-link">Follow its progress</Link> : null}
        <Button onPress={restart}>Start another</Button>
      </div>
    )
  }
  return (
    <form key={round} className="of-intake" noValidate onSubmit={(e) => { void submit(e) }}>
      <InputsForm autoFocus={again || round > 0} specs={screen.inputs} values={values} errors={errors} onChange={change} />
      {error ? <p className="error" role="alert">{error}</p> : null}
      {blocked ? <p className="why">{blocked}</p> : null}
      <button type="submit" className="of-btn primary" disabled={Boolean(blocked) || Boolean(busy)} aria-busy={Boolean(busy) || undefined}>{screen.submit ?? "Start"}</button>
    </form>
  )
}

export function FormView({ screen }: { screen: Form }) {
  const now = useNow()
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        <div className="of-form-page">
          <div className="main">
            <h2>{screen.title === "Form" ? screen.flow_title ?? screen.flow : screen.title}</h2>
            {screen.intro ? <div className="of-prompt-text">{markdown(screen.intro)}</div> : screen.description ? <p className="about">{screen.description}</p> : null}
            <Intake key={screen.flow} screen={screen} again={false} />
          </div>
          <section className="recent" aria-label="Latest runs">
            <h3>Latest</h3>
            {screen.recent.length ? (
              <ul className="of-list">
                {screen.recent.map((card) => (
                  <li key={card.run}>
                    <Link href={runHref(card.run)} className="of-recent">
                      <span className="title">{card.title ?? screen.flow_title ?? screen.flow}</span>
                      <span className="meta"><Status status={card.waiting && card.status !== "paused" ? "waiting" : card.status} size={12} /><span>{ago(card.created_at, now)}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="none">Nothing has been started from here yet.</p>}
          </section>
        </div>
      </div>
    </div>
  )
}
