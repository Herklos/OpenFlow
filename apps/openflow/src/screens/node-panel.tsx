import { useState, type ReactNode } from "react"
import { View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Select } from "../../../openboard/src/components/ui/form/select"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowNode, NodeState, RunState } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { elapsed, pretty, usageText } from "../model/format.ts"
import { nodeDetail, TYPE_NAMES } from "../model/node-text.ts"
import { canRetryFrom } from "../model/status.ts"
import { runKey } from "../model/stream.ts"
import { DecideForm } from "../ui/decide-form"
import { Row, TextLink } from "../ui/parts"
import { StatusPill, StatusText } from "../ui/status"
import { Code, T } from "../ui/text"
import { useNow } from "../ui/use-now.ts"
import { LogTail } from "./log-tail"

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const { theme } = useTheme()
  return (
    <View style={{ gap: theme.space[2] }}>
      <T step="row" weight="700" level={3}>{title}</T>
      {children}
    </View>
  )
}

function requestsFor(run: RunState, node: FlowNode, state: NodeState, needs: NeedItem[]): NeedItem[] {
  const listed = needs.filter((n) => n.run === run.id && n.node === node.id)
  if (listed.length || !state.request) return listed
  return [{ run: run.id, flow: run.flow, node: node.id, request: state.request }]
}

export function NodePanel({ run, node, state }: { run: RunState; node: FlowNode; state: NodeState }) {
  const { theme } = useTheme()
  const flow = useFlow()
  const { send, busy, error } = useGesture()
  const now = useNow(state.status === "running" || state.status === "waiting")
  const [item, setItem] = useState(0)
  const requests = state.status === "waiting" || state.status === "interrupted" ? requestsFor(run, node, state, flow.needs) : []
  const attempts = state.attempts
  const usage = attempts.reduce((sum, a) => ({
    input_tokens: a.usage?.input_tokens === undefined ? sum.input_tokens : (sum.input_tokens ?? 0) + a.usage.input_tokens,
    output_tokens: a.usage?.output_tokens === undefined ? sum.output_tokens : (sum.output_tokens ?? 0) + a.usage.output_tokens,
    cost_usd: a.usage?.cost_usd === undefined ? sum.cost_usd : (sum.cost_usd ?? 0) + a.usage.cost_usd,
  }), {} as { input_tokens?: number; output_tokens?: number; cost_usd?: number })
  const model = state.model ?? attempts[attempts.length - 1]?.model
  const facts: [string, string][] = [
    ["Type", `${TYPE_NAMES[node.type]}`],
    [node.type === "script" ? "Command" : "Runs", nodeDetail(node, model)],
    ["Visit", state.visit ? String(state.visit) : ""],
    ["Time", elapsed(state.started_at, state.ended_at, now)],
    ["Model", model ?? ""],
    ["Usage", usageText(usage)],
    ["Branch", state.worktree?.branch ?? ""],
  ]
  return (
    <View style={{ gap: theme.space[5] }}>
      <View style={{ gap: theme.space[2] }}>
        <StatusPill status={state.status} />
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", gap: theme.space[3] }}>
            <View style={{ width: 72 }}><T step="row" color="ink3">{k}</T></View>
            <View style={{ flex: 1, minWidth: 0 }}><T step="row" mono={k === "Command" || k === "Model" || k === "Branch"} lines={3}>{v}</T></View>
          </View>
        ))}
      </View>
      {requests.map((need) => (
        <Section key={`${need.index ?? ""}`} title={need.index === undefined ? (need.request.kind === "interrupted" ? "This node was interrupted" : "Your decision") : `Your decision, item ${need.index + 1}`}>
          <DecideForm need={need} />
        </Section>
      ))}
      {state.error ? (
        <Section title="Error">
          <T step="row" color="danger">{state.error.message}</T>
          <T step="meta" color="ink3" mono>{state.error.code}</T>
        </Section>
      ) : null}
      {state.output !== undefined ? <Section title="Output"><Code label={`Output of ${node.id}`}>{pretty(state.output)}</Code></Section> : null}
      {state.children.length ? (
        <Section title="Child runs">
          {state.children.map((id) => <TextLink key={id} href={`/run?id=${encodeURIComponent(id)}`}>{id}</TextLink>)}
        </Section>
      ) : null}
      {state.items && state.items.total > 1 ? (
        <Select accessibilityLabel="Item for the log" value={String(item)} onChange={(v) => setItem(Number(v))} options={Array.from({ length: state.items.total }, (_, i) => ({ value: String(i), label: `Log of item ${i + 1}` }))} />
      ) : null}
      {state.visit && (node.type === "agent" || node.type === "script") ? (
        <LogTail run={run.id} node={node.id} visit={state.visit} index={node.for_each ? item : undefined} active={state.status === "running"} revision={runKey(flow.live, run.id)} />
      ) : null}
      {attempts.length && node.type !== "human" ? (
        <Section title="Attempts">
          {attempts.map((a, i) => (
            <View key={i} style={{ gap: 2 }}>
              <Row>
                <T step="row">Attempt {a.n}</T>
                <StatusText status={a.status} />
                <T step="meta" color="ink3">{elapsed(a.started_at, a.ended_at, now)}{a.exit_code === undefined ? "" : `, exit ${a.exit_code}`}</T>
              </Row>
              {a.error ? <T step="meta" color="ink2">{a.error.message}</T> : null}
            </View>
          ))}
        </Section>
      ) : null}
      {canRetryFrom(run.status) && state.status !== "pending" ? (
        <View style={{ gap: theme.space[2], alignItems: "flex-start" }}>
          <Button variant="secondary" disabled={Boolean(flow.blocked)} busy={busy === "retry"} onPress={() => { void send({ type: "retry", run: run.id, node: node.id }, `Retrying from ${node.id}.`) }}>Retry from this node</Button>
          <T step="meta" color="ink3">{flow.blocked || "Keeps the outputs before it and runs it and what follows again."}</T>
          {error ? <T step="row" color="danger" alert>{error}</T> : null}
        </View>
      ) : null}
    </View>
  )
}
