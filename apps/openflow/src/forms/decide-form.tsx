import { useRef, useState, type KeyboardEvent } from "react"
import { approvalsOf, approvedLine, nameOf } from "../../../../src/flow/people/may.ts"
import type { HumanOption } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useRunStates } from "../api/use-graphs.ts"
import { useAnswerers, useMe } from "../api/use-me.ts"
import { useNow } from "../api/use-now.ts"
import { plainName } from "../data/format.ts"
import { plural } from "../model/format.ts"
import { alikeNeeds } from "../model/node-text.ts"
import { isMine } from "../model/reader/me.ts"
import { coerceForm, initialForm, untouched, type FormValues } from "../model/inputs.ts"
import { besideHelps } from "../screens/model/shown.ts"
import { reviewNote } from "../screens/model/review.ts"
import { autoText, dueInfo } from "../screens/model/due.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Field, TextArea } from "../ui/field"
import { ShownFiles } from "../blocks/shown-files"
import { ToolCall } from "../blocks/tool-call"
import { doubtOf, stillDoubted } from "./doubt.ts"
import { AlikeChoice } from "./alike"
import { ProposalsRequest } from "./proposals"
import { TalkRequest } from "./talk"
import { Fold } from "../data/fold"
import { Markdown } from "../ui/markdown.ts"
import { Row } from "../ui/row"
import { Text } from "../ui/text"
import { atField } from "./at-field.ts"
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
  const { blocked, client, needs, refresh, say } = useFlow()
  const { send, busy, error } = useGesture()
  const others = alikeNeeds(need, needs)
  const { why, people } = useAnswerers()
  const [together, setTogether] = useState(false)
  const [note, setNote] = useState("")
  const [noting, setNoting] = useState(false)
  const [values, setValues] = useState<FormValues>(() => initialForm(need.request.fields))
  const [start] = useState(values)
  const doubt = stillDoubted(doubtOf(need.request), start, values)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Which records are offered may depend on what the run was started with.
  const asks = Object.values(need.request.fields).some((spec) => spec.when?.includes("inputs."))
  const run = useRunStates([need.run])[need.run]
  const change = (next: FormValues) => { setErrors((last) => untouched(last, values, next)); setValues(next) }
  const [picked, setPicked] = useState("")
  const [sent, setSent] = useState("")
  const [beside, setBeside] = useState(false)
  const decide = async (choice: string, label: string) => {
    // Rejecting or skipping does not need the fields an approval asks for.
    const result = coerceForm(need.request.fields, values)
    const strict = choice !== "reject" && choice !== "fail" && choice !== "skip"
    const missing = needed(need.request.options.find((o) => o.id === choice)).filter((name) => result.inputs[name] === undefined || result.inputs[name] === "")
    const found = { ...(strict ? result.errors : {}), ...Object.fromEntries(missing.map((name) => [name, result.errors[name] ?? `Needed for ${label}`])) }
    setErrors(found)
    if (Object.keys(found).length) return
    setPicked(choice)
    const answer = (n: NeedItem) => ({ type: "decide" as const, run: n.run, node: n.node, index: n.index, since: n.request.since, choice, note: note.trim() || undefined, fields: result.inputs })
    const done = await send(answer(need), `Sent: ${label}.`, atField(need.request.fields, setErrors))
    if (!done) return
    if (together && others.length) {
      // Only the ones that were listed, each as it was read: an item that asks something new by now is not answered.
      let failed = 0
      for (const other of others) { try { await client.gesture(answer(other)) } catch { failed++ } }
      say(failed ? `Sent: ${label}, to ${others.length + 1 - failed} items. ${failed} could not be answered and still wait.` : `Sent: ${label}, to ${others.length + 1} items.`)
      refresh()
    }
    setSent(label)
    onDone?.()
  }
  const options = need.request.options
  const given = approvedLine(people, need.request)
  const takes = options.filter((o) => approvalsOf(o) > 1)
  if (sent) return <Text size={13} tone="ink2" alert>You chose {sent}. {takes.some((o) => o.label === sent) ? "It is done once enough people have chosen it." : "Waiting for the run to pick it up."}</Text>
  // Said once, whatever the choice, when none of them is this person's.
  const nos = options.map((o) => why(need.request, o))
  const barred = [...new Set(nos.filter(Boolean))]
  const hints = options.filter((o) => o.description)
  const main = options.find((o) => o.recommended) ?? options[0]
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.repeat || !main || blocked || busy || why(need.request, main)) return
    e.preventDefault()
    void decide(main.id, main.label)
  }
  const asked = need.request.call ? <ToolCall call={need.request.call} /> : <Fold height={320}><div className="of-prompt-text"><Markdown text={need.request.prompt} /></div></Fold>
  const files = <ShownFiles need={need} />
  const reviewed = reviewNote(run, need.node)
  const answer = (
    <>
      {reviewed ? <Text size={13} weight={600}>{reviewed}</Text> : null}
      {doubt.length ? <Text size={13} weight={600}>{plural(doubt.length, "value")} to check: {doubt.map((name) => need.request.fields[name]!.title ?? plainName(name)).join(", ")}.</Text> : null}
      <InputsForm doubt={doubt} inputs={asks ? run?.inputs ?? {} : undefined} specs={marked(need.request)} values={values} errors={errors} onChange={change} />
      {noting ? (
        <Field label="Note (optional)">
          <TextArea autoFocus value={note} onChange={setNote} rows={2} label="Note" />
        </Field>
      ) : <button type="button" className="of-more of-add-note" onClick={() => setNoting(true)}>Add a note</button>}
      <AlikeChoice need={need} others={others} checked={together} onChange={setTogether} />
      {hints.map((o) => <Text key={o.id} size={12} tone="ink2">{o.label}: {o.description}</Text>)}
      <Row wrap>
        {options.map((option) => (
          <Button
            key={option.id}
            kind={option === main ? "primary" : "default"}
            disabled={Boolean(blocked) || Boolean(busy) || Boolean(why(need.request, option))}
            busy={Boolean(busy) && picked === option.id}
            onPress={() => { void decide(option.id, option.label) }}
          >
            {together && others.length ? `${option.label}, all ${others.length + 1}` : option.label}
          </Button>
        ))}
      </Row>
      {takes.map((o) => <Text key={o.id} size={12} tone="ink2">{o.label} takes {approvalsOf(o)} people.{given.startsWith(`${o.label}:`) ? ` Chosen by ${need.request.approvals!.map((a) => nameOf(people, a.by)).join(", ")} so far.` : ""}</Text>)}
      {blocked ? <Text size={12} tone="ink2">{blocked}</Text> : barred.map((text) => <Text key={text} size={12} tone="ink2">{text[0]!.toUpperCase() + text.slice(1)}.</Text>)}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
    </>
  )
  return (
    <div className="of-stack" style={{ gap: 12 }} onKeyDown={keys}>
      {listed ? null : <RequestFacts request={need.request} />}
      {beside ? null : <>{asked}{files}</>}
      {besideHelps(need.request) ? <div className="of-beside-open"><Button small onPress={() => setBeside(true)}>Check side by side</Button></div> : null}
      {beside ? (
        <Dialog open onClose={() => setBeside(false)} title={need.title ?? need.flow} testID="beside" full>
          <div className="of-beside">
            <div className="files">{files}</div>
            <div className="of-stack" style={{ gap: 12 }}>{asked}{answer}</div>
          </div>
        </Dialog>
      ) : answer}
    </div>
  )
}

/** The form for a request, by what is asked: a choice, a tool call to allow, proposals to pick from, or a conversation. */
export function DecideForm(props: { need: NeedItem; listed?: boolean; onDone?: () => void }) {
  const { chat, picking } = props.need.request
  // A step that asks something new, while its question is open, starts a new form: what was typed was for the old one.
  const { since } = props.need.request
  const first = useRef(since)
  const changed = first.current !== since ? <Text size={13} alert>This question changed while it was open. Read it again.</Text> : null
  if (!chat && !picking) return <>{changed}<Decide key={since} {...props} /></>
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      {chat ? null : changed}
      {props.listed ? null : <RequestFacts request={props.need.request} />}
      {picking ? <ProposalsRequest need={props.need} onDone={props.onDone} /> : <TalkRequest need={props.need} onDone={props.onDone} />}
    </div>
  )
}
