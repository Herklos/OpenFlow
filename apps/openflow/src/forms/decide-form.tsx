import { useState, type KeyboardEvent } from "react"
import type { HumanOption } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useRunStates } from "../api/use-graphs.ts"
import { useMe } from "../api/use-local.ts"
import { useNow } from "../api/use-now.ts"
import { isMine } from "../model/reader/me.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../model/inputs.ts"
import { autoText, dueInfo } from "../screens/model/due.ts"
import { Button } from "../ui/button"
import { Field, TextArea } from "../ui/field"
import { ToolCall } from "../blocks/tool-call"
import { ProposalsRequest } from "./proposals"
import { TalkRequest } from "./talk"
import { Fold } from "../data/fold"
import { Markdown } from "../ui/markdown.ts"
import { Row } from "../ui/row"
import { Text } from "../ui/text"
import { InputsForm } from "./inputs-form"
import "../styles/data.css"

function RequestFacts({ request }: { request: NeedItem["request"] }) {
  const now = useNow()
  const me = useMe()
  const due = dueInfo(request, now)
  const auto = autoText(request, now)
  if (!request.assignee && !due && !auto) return null
  return (
    <p className="of-asked">
      {request.assignee ? <span>{isMine(request.assignee, me) ? "For you" : `For ${request.assignee}`}</span> : null}
      {due ? <span className={due.late ? "late" : undefined} title={due.title}>{due.text}</span> : null}
      {auto ? <span>{auto}</span> : null}
    </p>
  )
}

/** The fields a choice cannot do without. */
const needed = (option: HumanOption | undefined): string[] => (option as { requires?: string[] } | undefined)?.requires ?? []

/** The fields as the form shows them: one that only some choices need says which. */
function marked(request: NeedItem["request"]): NeedItem["request"]["fields"] {
  return Object.fromEntries(Object.entries(request.fields).map(([name, spec]) => {
    const wants = request.options.filter((o) => needed(o).includes(name)).map((o) => o.label)
    if (!wants.length || spec.required) return [name, spec]
    return [name, { ...spec, description: [spec.description, `Needed for ${wants.join(", ")}.`].filter(Boolean).join(" ") }]
  }))
}

/** A waiting request: what is asked, the choices, a note and any fields. `listed`: the row above says who and by when. */
function Decide({ need, listed, onDone }: { need: NeedItem; listed?: boolean; onDone?: () => void }) {
  const { blocked } = useFlow()
  const { send, busy, error } = useGesture()
  const [note, setNote] = useState("")
  const [noting, setNoting] = useState(false)
  const [values, setValues] = useState<FormValues>(() => initialForm(need.request.fields))
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Which records are offered may depend on what the run was started with.
  const asks = Object.values(need.request.fields).some((spec) => spec.when?.includes("inputs."))
  const run = useRunStates(asks ? [need.run] : [])[need.run]
  const change = (next: FormValues) => { setErrors((last) => untouched(last, values, next)); setValues(next) }
  const [picked, setPicked] = useState("")
  const [sent, setSent] = useState("")
  const decide = async (choice: string, label: string) => {
    // Rejecting or skipping does not need the fields an approval asks for.
    const result = coerceForm(need.request.fields, values)
    const strict = choice !== "reject" && choice !== "fail" && choice !== "skip"
    const missing = needed(need.request.options.find((o) => o.id === choice)).filter((name) => result.inputs[name] === undefined || result.inputs[name] === "")
    const found = { ...(strict ? result.errors : {}), ...Object.fromEntries(missing.map((name) => [name, result.errors[name] ?? `Needed for ${label}`])) }
    setErrors(found)
    if (Object.keys(found).length) return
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
      {listed ? null : <RequestFacts request={need.request} />}
      {need.request.call ? <ToolCall call={need.request.call} /> : <Fold height={320}><div className="of-prompt-text"><Markdown text={need.request.prompt} /></div></Fold>}
      <InputsForm inputs={asks ? run?.inputs ?? {} : undefined} specs={marked(need.request)} values={values} errors={errors} onChange={change} />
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

/** The form for a request, by what is asked: a choice, a tool call to allow, proposals to pick from, or a conversation. */
export function DecideForm(props: { need: NeedItem; listed?: boolean; onDone?: () => void }) {
  const { chat, picking } = props.need.request
  if (!chat && !picking) return <Decide {...props} />
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      {props.listed ? null : <RequestFacts request={props.need.request} />}
      {picking ? <ProposalsRequest need={props.need} onDone={props.onDone} /> : <TalkRequest need={props.need} onDone={props.onDone} />}
    </div>
  )
}
