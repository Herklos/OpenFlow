import { useState, type KeyboardEvent } from "react"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useNow } from "../api/use-now.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../model/inputs.ts"
import { autoText, dueInfo } from "../screens/model/due.ts"
import { Button } from "../ui/button"
import { Field, TextArea } from "../ui/field"
import { Markdown } from "../ui/markdown.ts"
import { Row } from "../ui/row"
import { Text } from "../ui/text"
import { InputsForm } from "./inputs-form"
import "../styles/data.css"

/** A long question is folded, so the choices stay within reach. */
function Prompt({ text }: { text: string }) {
  const long = text.length > 280 || text.split("\n").length > 5
  const [open, setOpen] = useState(false)
  return (
    <div className="of-prompt">
      <div className={long && !open ? "of-prompt-text folded" : "of-prompt-text"}><Markdown text={text} /></div>
      {long ? <button type="button" className="of-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show all"}</button> : null}
    </div>
  )
}

function RequestFacts({ request }: { request: NeedItem["request"] }) {
  const now = useNow()
  const due = dueInfo(request, now)
  const auto = autoText(request, now)
  if (!request.assignee && !due && !auto) return null
  return (
    <p className="of-asked">
      {request.assignee ? <span>For {request.assignee}</span> : null}
      {due ? <span className={due.late ? "late" : undefined} title={due.title}>{due.text}</span> : null}
      {auto ? <span>{auto}</span> : null}
    </p>
  )
}

/** A waiting request: what is asked, the choices, a note and any fields. */
export function DecideForm({ need, onDone }: { need: NeedItem; onDone?: () => void }) {
  const { blocked } = useFlow()
  const { send, busy, error } = useGesture()
  const [note, setNote] = useState("")
  const [noting, setNoting] = useState(false)
  const [values, setValues] = useState<FormValues>(() => initialForm(need.request.fields))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const change = (next: FormValues) => { setErrors((last) => untouched(last, values, next)); setValues(next) }
  const [picked, setPicked] = useState("")
  const [sent, setSent] = useState("")
  const decide = async (choice: string, label: string) => {
    // Rejecting or skipping does not need the fields an approval asks for.
    const result = coerceForm(need.request.fields, values)
    const strict = choice !== "reject" && choice !== "fail" && choice !== "skip"
    setErrors(strict ? result.errors : {})
    if (strict && Object.keys(result.errors).length) return
    setPicked(choice)
    const done = await send({ type: "decide", run: need.run, node: need.node, index: need.index, choice, note: note.trim() || undefined, fields: result.inputs }, `Sent: ${label}.`)
    if (!done) return
    setSent(label)
    onDone?.()
  }
  if (sent) return <Text size={13} tone="ink2" alert>You chose {sent}. Waiting for the run to pick it up.</Text>
  const options = need.request.options
  const hints = options.filter((o) => o.description)
  const main = options.find((o) => o.recommended) ?? options[0]
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.repeat || !main || blocked || busy) return
    e.preventDefault()
    void decide(main.id, main.label)
  }
  return (
    <div className="of-stack" style={{ gap: 12 }} onKeyDown={keys}>
      <RequestFacts request={need.request} />
      <Prompt text={need.request.prompt} />
      <InputsForm specs={need.request.fields} values={values} errors={errors} onChange={change} />
      {noting ? (
        <Field label="Note (optional)">
          <TextArea autoFocus value={note} onChange={setNote} rows={2} label="Note" />
        </Field>
      ) : <button type="button" className="of-more of-add-note" onClick={() => setNoting(true)}>Add a note</button>}
      {hints.map((o) => <Text key={o.id} size={12} tone="ink2">{o.label}: {o.description}</Text>)}
      <Row wrap>
        {options.map((option) => (
          <Button
            key={option.id}
            kind={option === main ? "primary" : "default"}
            disabled={Boolean(blocked) || Boolean(busy)}
            busy={Boolean(busy) && picked === option.id}
            onPress={() => { void decide(option.id, option.label) }}
          >
            {option.label}
          </Button>
        ))}
      </Row>
      {blocked ? <Text size={12} tone="ink2">{blocked}</Text> : null}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
    </div>
  )
}
