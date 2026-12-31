import type { FlowEvent, FlowNode, NodeState, RunState } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useNow } from "../api/use-now.ts"
import { DecideForm } from "../forms/decide-form"
import { Proposals } from "../forms/proposals"
import { Talk } from "../forms/talk"
import { ResendDialog } from "../forms/resend-dialog"
import { elapsed, plural, usageText } from "../model/format.ts"
import { modelUnknown } from "../../../../src/flow/run/proposals/words.ts"
import { needItem, nodeDetail, TYPE_NAMES } from "../model/node-text.ts"
import { canRetryFrom } from "../model/status.ts"
import { runKey } from "../model/stream.ts"
import { Button } from "../ui/button"
import { Row } from "../ui/row"
import { Status } from "../ui/status"
import { Text, TextLink } from "../ui/text"
import { LogTail } from "./log-tail"
import { PartLogs } from "./part-logs"
import { filesOf } from "./model/files.ts"
import { SAME_MAKER, sameMaker } from "./model/review.ts"
import { waitOf } from "./model/waits.ts"
import { decided, NodeOutput } from "./node-output"
import { RunFiles } from "./run-files"
import { Attempts, Trouble } from "./run/attempts"
import { KeepCase } from "./run/keep-case"
import { Awaited, Waits } from "./run/waits"
import { ToolCalls } from "./tool-calls"

function requestsFor(run: RunState, node: FlowNode, state: NodeState, needs: NeedItem[]): NeedItem[] {
  const listed = needs.filter((n) => n.run === run.id && n.node === node.id)
  // A question of a run this step started is answered here too, and says which run asks.
  if (!listed.length && state.children.length) return needs.filter((n) => state.children.includes(n.run))
  if (listed.length || !state.request) return listed
  return [{ run: run.id, flow: run.flow, node: node.id, request: state.request }]
}

/** `at` is the time the replay shows, null at the present: nothing can be decided or retried in the past. */
export function NodePanel({ run, node, state, at, events }: { events: FlowEvent[]; run: RunState; node: FlowNode; state: NodeState; at: number | null }) {
  const past = at !== null
  const flow = useFlow()
  const gesture = useGesture()
  const { send, busy, error } = gesture
  const clock = useNow(!past && (["running", "waiting", "retrying", "queued"].includes(state.status)))
  const now = at ?? clock
  const waiting = state.status === "waiting" || state.status === "interrupted"
  // A conversation is drawn as one, also when the agent is to speak or when it has ended.
  const chats = node.type === "chat" ? (state.chat ?? []) : []
  const requests = waiting && !past && !chats.length ? requestsFor(run, node, state, flow.needs) : []
  const attempts = state.attempts
  const usage = attempts.reduce((sum, a) => ({
    input_tokens: a.usage?.input_tokens === undefined ? sum.input_tokens : (sum.input_tokens ?? 0) + a.usage.input_tokens,
    output_tokens: a.usage?.output_tokens === undefined ? sum.output_tokens : (sum.output_tokens ?? 0) + a.usage.output_tokens,
    cost_usd: a.usage?.cost_usd === undefined ? sum.cost_usd : (sum.cost_usd ?? 0) + a.usage.cost_usd,
  }), {} as { input_tokens?: number; output_tokens?: number; cost_usd?: number })
  // Who wrote which proposal is told once one is picked.
  const proposals = node.type === "agent" && node.proposals ? state.proposals ?? [] : []
  const secret = node.type === "agent" && node.proposals?.pick === "person" && !proposals.some((p) => p.picked)
  const model = state.model ?? attempts[attempts.length - 1]?.model
  const command = node.type === "script"
  const does = node.type === "script" ? "Command" : node.type === "http" ? "Request" : node.type === "tool" ? "Calls" : node.type === "record" ? "Does" : "Runs"
  const files = filesOf(run, node.id)
  const facts: [string, string, boolean][] = [
    ["Type", TYPE_NAMES[node.type], false],
    [node.type === "human" ? "" : does, node.type === "human" ? "" : secret ? `${proposals.length || "Several"} proposals` : nodeDetail(node, model, modelUnknown(state)), command],
    ["Visit", state.visit > 1 ? String(state.visit) : "", false],
    ["Time", elapsed(state.started_at, state.ended_at, now), false],
    ["Usage", Object.values(usage).some(Boolean) ? usageText(usage) : "", false],
    ["Branch", state.worktree ? `${state.worktree.repository ? `${state.worktree.repository}: ` : ""}${state.worktree.branch}` : "", true],
  ]
  // With items, the log belongs to the item that is open, and is drawn with it.
  const eachItem = Boolean(node.for_each && state.items?.total)
  const failed = eachItem ? state.items!.failed : 0
  const log = (index: number | undefined) => (state.visit && (node.type === "agent" || node.type === "script")
    ? <LogTail run={run.id} node={node.id} visit={state.visit} index={index} agent={node.type === "agent"} active={!past && state.status === "running"} revision={runKey(flow.live, run.id)} output={node.for_each || index !== undefined ? undefined : state.output} />
    : null)
  return (
    <div className="of-panel-body">
      <Status status={state.status} size={15} label={decided(node, state)} />
      {node.type === "chat" ? chats.map((chat) => (
        <section key={`chat ${state.visit} ${chat.index ?? ""}`}>
          <h3>{chat.index === undefined ? "Conversation" : `Conversation, item ${chat.index + 1}`}</h3>
          <Talk run={run} node={node} chat={chat} at={at} since={flow.needs.find((n) => n.run === run.id && n.node === node.id && n.index === chat.index)?.request.since} />
        </section>
      )) : null}
      {requests.map((need) => (
        <section key={`${need.run}/${need.node}/${need.index ?? ""}`} className="of-decide">
          <h3>{!needItem(need) ? (need.request.kind === "interrupted" ? "This step was interrupted" : need.request.kind === "tool" ? "The agent asks to use a tool" : need.request.chat ? "Conversation" : need.request.picking ? "Proposals" : "Your decision") : `Your decision${needItem(need)}`}</h3>
          {need.run === run.id ? null : <Text size={13} tone="ink2">Asked by <TextLink href={`/run?id=${encodeURIComponent(need.run)}&node=${encodeURIComponent(need.node)}`}>{need.title ?? need.flow}</TextLink></Text>}
          <DecideForm need={need} />
        </section>
      ))}
      {node.type === "agent" && proposals.length && !requests.some((n) => n.request.picking) ? <section><h3>Proposals</h3><Proposals node={node} state={state} /></section> : null}
      <dl className="of-facts">
        {facts.filter(([, v]) => v).map(([k, v, mono]) => (
          <div key={k}><dt>{k}</dt><dd className={mono ? "mono" : undefined} title={v}>{v}</dd></div>
        ))}
      </dl>
      {sameMaker(state) ? <Text size={13}>{SAME_MAKER}</Text> : null}
      {state.error ? (
        <Trouble error={state.error} flow={run.flow} />
      ) : null}
      {state.awaits ? <Awaited awaits={state.awaits} now={now} /> : null}
      {(state.status as string) === "queued" ? <Waits wait={waitOf(state)} now={now} /> : null}
      {state.output !== undefined || eachItem ? <NodeOutput key={`${node.id}/${state.visit}`} run={run} node={node} state={state} at={at} log={eachItem ? log : undefined} /> : null}
      {state.children.length ? (
        <section>
          <h3>Child runs</h3>
          {state.children.map((id) => <TextLink key={id} href={`/run?id=${encodeURIComponent(id)}`}>{id}</TextLink>)}
        </section>
      ) : null}
      <ToolCalls events={events} node={node} state={state} at={at} />
      {files.length ? <RunFiles run={run} files={files} /> : null}
      {proposals.length ? (secret ? null : <PartLogs state={state} log={log} />) : eachItem ? null : log(undefined)}
      {attempts.length && !eachItem && !proposals.length && node.type !== "human" ? (
        <Attempts node={node} state={state} flow={run.flow} now={now} past={past} />
      ) : null}
      {!past && !eachItem && !proposals.length && node.type === "agent" && state.status === "succeeded" ? <KeepCase run={run} node={node} /> : null}
      {!past && canRetryFrom(run.status) && state.status !== "pending" ? (
        <section>
          <Row gap={8} wrap>
            {failed ? <Button disabled={Boolean(flow.blocked)} busy={busy === "retry"} onPress={() => { void send({ type: "retry", run: run.id, node: node.id }, `Retrying ${plural(failed, "failed item")}.`) }}>Retry {plural(failed, "failed item")}</Button> : null}
            <Button disabled={Boolean(flow.blocked)} busy={busy === "retry"} onPress={() => { void send({ type: "retry", run: run.id, node: node.id, ...(eachItem ? { all: true } : {}) }, `Retrying from ${node.id}.`) }}>{eachItem ? "Run every item again" : "Retry from this step"}</Button>
          </Row>
          <Text size={12} tone="ink2">{flow.blocked || (failed ? "A retry keeps the items that finished. Either way, what follows runs again." : "Keeps the outputs before it and runs it and what follows again.")}</Text>
          <ResendDialog gesture={gesture} />
          {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
        </section>
      ) : null}
    </div>
  )
}
