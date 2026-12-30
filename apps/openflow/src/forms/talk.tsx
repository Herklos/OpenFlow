// The conversation of a `chat` step: what was said, a box to answer in, and what ends it.
import { useEffect, useState, type ReactNode } from "react"
import type { ChatNode, ChatState, Json, OutputSchema, RunState } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useAnswerers } from "../api/use-me.ts"
import { nameOf } from "../../../../src/flow/people/may.ts"
import { useGesture } from "../api/use-gesture.ts"
import { useRunStates } from "../api/use-graphs.ts"
import { Conversation } from "../blocks/conversation"
import { Fold } from "../data/fold"
import { Value } from "../data/value"
import { chatStage, messagesOf } from "../screens/model/talk.ts"
import { Loading } from "../ui/banner"
import { Button } from "../ui/button"
import { Text } from "../ui/text"

function Result({ value, schema, children }: { value: Json; schema?: OutputSchema; children: ReactNode }) {
  return <div className="of-talk-end"><h4>What the agent wrote down</h4><Fold height={320}><Value value={value} schema={schema} label="Result" /></Fold>{children}</div>
}

/** `at` is the time the replay shows: a conversation of the past is read, not answered. */
export function Talk({ run, node, chat, since, at = null, onDone }: { /** Of the question that is shown. */ since?: string; run: RunState; node: ChatNode; chat: ChatState; at?: number | null; onDone?: () => void }) {
  const flow = useFlow()
  const { why, people } = useAnswerers()
  const asked = run.nodes[node.id]?.request ?? { prompt: "", options: [], fields: {}, since: "", kind: "human" as const, assignee: node.assignee }
  const blocked = flow.blocked || why(asked)
  const { send, busy, error } = useGesture()
  const [picked, setPicked] = useState("")
  const stage = chatStage(chat, node, ["succeeded", "failed", "cancelled", "skipped"].includes(run.nodes[node.id]?.status ?? "") || !["running", "waiting"].includes(run.status))
  const place = { run: run.id, node: node.id, index: chat.index }
  const messages = messagesOf(chat, at).map((m) => (m.own && m.said ? { ...m, who: nameOf(people, m.said), own: m.said === flow.info?.me?.id } : m))
  const label = `Conversation at ${node.title ?? node.id}`
  if (at !== null) return <Conversation label={label} messages={messages} />
  const decide = async (choice: string, name: string) => {
    setPicked(choice)
    const sent = await send({ type: "decide", ...place, since, choice }, `Sent: ${name}.`)
    // With a result to write, the conversation goes on until that is confirmed.
    if (sent && (!node.output || chat.draft !== undefined)) onDone?.()
  }
  const main = node.options.find((o) => o.recommended) ?? node.options[0]
  const choices = (
    <>
      <div className="of-actions">
        {node.options.map((option) => (
          <Button key={option.id} kind={option === main && (stage.draft || stage.full) ? "primary" : "default"} disabled={Boolean(blocked) || Boolean(busy) || Boolean(stage.busy) || !messages.length} busy={busy === "decide" && picked === option.id} onPress={() => { void decide(option.id, option.label) }}>{option.label}</Button>
        ))}
      </div>
      {node.options.filter((o) => o.description).map((o) => <p key={o.id} className="of-note">{o.label}: {o.description}</p>)}
    </>
  )
  return (
    <Conversation
      label={label}
      messages={messages}
      busy={stage.busy}
      closed={stage.closed ?? (blocked || undefined)}
      error={busy ? undefined : error || undefined}
      onSay={async (text) => Boolean(await send({ type: "say", ...place, text }, ""))}
    >
      {stage.failed ? (
        <div className="of-talk-end" role="alert">
          <Text size={13} tone="failed">The agent could not answer. {stage.failed}</Text>
          <div className="of-actions"><Button disabled={Boolean(blocked)} busy={busy === "retry"} onPress={() => { void send({ type: "retry", run: run.id, node: node.id }, "Asking again.") }}>Try again</Button></div>
        </div>
      ) : null}
      {stage.ended ? null : stage.draft ? <Result value={chat.draft!} schema={node.output}>{choices}{stage.full ? null : <p className="of-note">To change it, say what is wrong.</p>}</Result>
        : <div className="of-talk-end"><p className="of-note">{node.output ? "When you have said enough, end it here. The agent then writes the result for you to confirm." : "When you have said enough, end it here."}</p>{choices}</div>}
    </Conversation>
  )
}

/** A conversation among other requests. It stays in the list while it is open here, also when the agent is to speak. */
export function TalkRequest({ need, onDone }: { need: NeedItem; onDone?: () => void }) {
  const flow = useFlow()
  const run = useRunStates([need.run])[need.run]
  const node = run?.def.nodes.find((n) => n.id === need.node)
  const chat = run?.nodes[need.node]?.chat?.find((c) => c.index === need.index)
  useEffect(() => flow.hold(need), [need.run, need.node, need.index])
  const over = Boolean(chat?.done)
  useEffect(() => { if (over) onDone?.() }, [over])
  if (!run || node?.type !== "chat") return <Loading />
  return <Talk run={run} node={node} since={need.request.since} chat={chat ?? { index: need.index, messages: [], replying: false, turns: 0 }} onDone={onDone} />
}
