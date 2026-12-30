// A conversation as a log: who and when at the side, what was said beside it. It knows nothing of runs or agents.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { markdown } from "../ui/markdown.ts"
import { Button } from "../ui/button"
import { Field, TextArea } from "../ui/field"
import { StatusMark } from "../ui/status"
import "../styles/conversation.css"

export type Message = { id: string; who: string; /** Whether the reader said it. */ own?: boolean; /** The id of who said it, where people are told apart. */ said?: string; time: string; /** The full date, on hover. */ title?: string; text: string }

type Props = {
  label: string
  messages: Message[]
  /** Who is expected to speak: said in words, with the mark of its state. */
  busy?: string
  /** Why nothing can be said now, or "" when that is plain. The box goes away and this stays. */
  closed?: string
  /** Resolves to true when it was sent. The box keeps the text otherwise. */
  onSay?: (text: string) => Promise<boolean>
  error?: string
  /** Under the box: what ends the conversation, or the result to confirm. */
  children?: ReactNode
}

const NEAR = 80

export function Conversation({ label, messages, busy, closed, onSay, error, children }: Props) {
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const log = useRef<HTMLOListElement>(null)
  const near = useRef(true)
  const count = messages.length
  // Follows what is said, unless the reader went back to read.
  useEffect(() => {
    const el = log.current
    if (el && near.current) el.scrollTop = el.scrollHeight
  }, [count, busy])
  const say = async () => {
    if (!text.trim() || sending || !onSay) return
    setSending(true)
    near.current = true
    const sent = await onSay(text.trim())
    setSending(false)
    if (sent) setText("")
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.repeat) return
    e.preventDefault()
    e.stopPropagation()
    void say()
  }
  return (
    <div className="of-talk">
      {count ? (
        <ol ref={log} className="log" role="log" aria-label={label} tabIndex={0} onScroll={(e) => { const el = e.currentTarget; near.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR }}>
          {messages.map((message, i) => (
            <li key={message.id} className={message.own ? "own" : undefined}>
              <p className="by"><b className={messages[i - 1]?.who === message.who ? "again" : undefined}>{message.who}</b> <span title={message.title}>{message.time}</span></p>
              <div className="of-prompt-text">{markdown(message.text)}</div>
            </li>
          ))}
        </ol>
      ) : busy ? null : <p className="of-note">Nothing has been said yet.</p>}
      <p className="busy" role="status">{busy ? <><StatusMark status="running" /> {busy}</> : null}</p>
      {closed !== undefined ? (closed ? <p className="of-note">{closed}</p> : null) : onSay ? (
        <div className="say" onKeyDown={keys}>
          <Field label="Your answer" error={error}><TextArea value={text} rows={3} readOnly={sending} onChange={setText} /></Field>
          <div className="send"><Button kind="primary" busy={sending} disabled={!text.trim()} onPress={() => { void say() }}>Send</Button><span className="of-note keys">Ctrl or Cmd and Enter sends it.</span></div>
        </div>
      ) : null}
      {children}
    </div>
  )
}
