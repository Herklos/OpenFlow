import { useEffect, useState } from "react"
import { useLocalSearchParams } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { RunState, Usage } from "../../../../src/flow/types.ts"
import type { RunPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useNow } from "../api/use-now.ts"
import { useResource } from "../api/use-resource.ts"
import { ResendDialog } from "../forms/resend-dialog"
import { GraphView } from "../graph/graph-view"
import { focusStop, panelKeys } from "../graph/focus.ts"
import { elapsed, plural } from "../model/format.ts"
import { errorText, nodeTitle } from "../model/node-text.ts"
import { asDrawn, isLive, runActions, type RunAction } from "../model/status.ts"
import { runKey, runsKey } from "../model/stream.ts"
import { useReplay } from "../replay/index"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Row } from "../ui/row"
import { Status } from "../ui/status"
import { Text, TextLink } from "../ui/text"
import { StoppedProviders } from "../settings/kit/stopped-providers"
import { NodePanel } from "./node-panel"
import { PrintButton } from "../blocks/sheet-tools"
import { RunReport } from "./run/run-report"
import { spentText } from "./model/spent.ts"
import { waitOf } from "./model/waits.ts"
import { Waits } from "./run/waits"
import { RunSummaryPanel } from "./run/run-summary"

const ACTIONS: Record<RunAction, { label: string; done: string }> = {
  cancel: { label: "Cancel run", done: "Cancelling the run." },
  pause: { label: "Pause", done: "Pausing the run." },
  resume: { label: "Resume", done: "Resuming the run." },
  retry: { label: "Retry run", done: "Retrying the run." },
}

function Header({ run, total, chain, onDetails }: { run: RunState; total: Usage; chain?: RunPayload["chain"]; /** Where the side column has no room. */ onDetails?: () => void }) {
  const flow = useFlow()
  const gesture = useGesture()
  const { send, busy, error } = gesture
  const now = useNow(isLive(run.status))
  // Resuming before the provider is back would only pause again.
  const stopped = run.pause?.reason === "provider" && flow.suspended.some((s) => run.pause!.providers?.includes(s.provider))
  const actions = runActions(run.status).filter((action) => action !== "resume" || !stopped)
  const [asking, setAsking] = useState(false)
  const gone = !!run.forgotten
  const act = (action: RunAction) => send({ type: action, run: run.id }, ACTIONS[action].done)
  return (
    <div className="of-bar">
      <div className="name">
        <h1>{gone ? run.def.title ?? run.flow : run.title ?? run.def.title ?? run.flow}</h1>
        <div className="meta">
          <Status status={run.status} />
          <span>{elapsed(run.first_started_at ?? run.started_at, run.ended_at, now)}</span>
          {total.cost_usd ? <span title="Cost so far">{spentText(total.cost_usd)}</span> : null}
          {chain && (chain.usage.cost_usd ?? 0) > (total.cost_usd ?? 0) ? <span title="Cost so far, with the runs it set off">{spentText(chain.usage.cost_usd!)} with {plural(chain.runs, "run")} it set off</span> : null}
          <TextLink href={`/flow?name=${encodeURIComponent(run.flow)}`}>{run.flow}</TextLink>
          <span className="id">{run.id}</span>
        </div>
        {run.error ? <Text size={13} tone="failed">{run.error.node ? `${run.error.node}: ` : ""}{errorText(run.error)}</Text> : null}
        {gone ? <Text size={13}>What this run read, wrote and answered was removed when a person was forgotten. Its times, choices and costs stay.</Text> : null}
        {run.status === "queued" && run.waits_for ? <Text size={13}>Starts when <TextLink href={`/run?id=${encodeURIComponent(run.waits_for)}`}>the run before it</TextLink> has ended: both are about “{run.queue?.key}”, and this flow does one at a time.</Text> : null}
        {run.status === "queued" && !run.waits_for && waitOf(run) ? <Waits wait={waitOf(run)} now={now} what="run" /> : null}
        {run.status === "paused" && run.pause?.message && run.pause.reason !== "provider" ? <Text size={13}>{run.pause.message.replace(/^[a-z]/, (c) => c.toUpperCase())}</Text> : null}
        {run.status === "paused" && run.pause?.reason === "budget" ? <Text size={13}><TextLink href="/settings?section=spending">See the spending</TextLink></Text> : null}
        {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      </div>
      <div className="tools">
        {actions.map((action) => (
          <Button
            key={action}
            kind={action === "cancel" ? "danger" : "default"}
            disabled={Boolean(flow.blocked)}
            title={flow.blocked || (action === "cancel" ? `Cancel ${run.title ?? run.flow}` : undefined)}
            busy={busy === action}
            label={flow.blocked ? `${ACTIONS[action].label}. ${flow.blocked}` : ACTIONS[action].label}
            onPress={() => { if (action === "cancel") setAsking(true); else void act(action) }}
          >
            {ACTIONS[action].label}
          </Button>
        ))}
        {onDetails ? <Button testID="run-details" onPress={onDetails}>Details</Button> : null}
        <PrintButton />
      </div>
      <ResendDialog gesture={gesture} />
      <Dialog open={asking && actions.includes("cancel")} onClose={() => setAsking(false)} title="Cancel this run?" focusSelector="[data-testid=keep-run]">
        <Text size={15}>The steps at work are stopped. What finished is kept, and you can retry the run later.</Text>
        <Row gap={8} wrap>
          <Button testID="keep-run" onPress={() => setAsking(false)}>Keep it running</Button>
          <Button kind="danger" busy={busy === "cancel"} onPress={() => { void act("cancel").then(() => setAsking(false)) }}>Cancel run</Button>
        </Row>
      </Dialog>
    </div>
  )
}

const needsLook = (run: RunState): string =>
  Object.values(run.nodes).find((n) => n.status === "waiting" && (n.request || n.children.length))?.id
  ?? Object.values(run.nodes).find((n) => n.status === "interrupted" || n.status === "failed")?.id
  ?? Object.values(run.nodes).find((n) => n.status === "running" || n.status === "retrying" || ["paused", "queued"].includes(n.status))?.id
  ?? ""

function RunView({ run, total, chain, wanted }: { run: RunState; total: Usage; chain?: RunPayload["chain"]; wanted?: string }) {
  const { isPhone, width } = useViewport()
  // The side column needs room next to the graph; narrower screens get a sheet.
  const side = width >= 1024
  const { shown: folded, at, bar, events } = useReplay(run)
  const shown = asDrawn(folded)
  // `undefined`: nothing picked yet, so a wide screen follows the stop that needs looking at.
  const [picked, setPicked] = useState<string | undefined>(wanted)
  useEffect(() => { if (wanted) setPicked(wanted) }, [wanted])
  const selected = picked ?? (side ? needsLook(shown) : "")
  const node = run.def.nodes.find((n) => n.id === selected)
  const state = node ? shown.nodes[node.id] ?? { id: node.id, status: "pending" as const, visit: 0, attempts: [], children: [] } : null
  const [details, setDetails] = useState(false)
  const summary = <RunSummaryPanel run={shown} total={folded === run ? total : shown.usage} chain={folded === run ? chain : undefined} events={events} at={at} />
  const panel = node && state ? <NodePanel key={`${run.id}/${node.id}`} run={shown} node={node} state={state} at={at} events={events} /> : null
  return (
    <div className="of-screen">
      <Header run={run} total={total} chain={chain} onDetails={side ? undefined : () => setDetails(true)} />
      <RunReport run={shown} />
      {run.status === "paused" && run.pause?.reason === "provider" ? <div className="of-run-stopped"><StoppedProviders only={run.pause.providers} /></div> : null}
      <div className="of-split">
        <GraphView def={run.def} run={shown} selected={node ? { kind: "node", id: node.id } : null} onSelect={(next) => setPicked(next?.kind === "node" ? next.id : "")} />
        {side ? (
          <aside className="of-inspector" aria-label={node ? `Step ${node.id}` : "Run details"} onKeyDown={node ? panelKeys(node.id, () => setPicked("")) : undefined}>
            {node ? (
              <>
                <div className="of-inspector-head">
                  <h2>{nodeTitle(node)}</h2>
                  <Button kind="quiet" small onPress={() => { focusStop(node.id); setPicked("") }}>Close</Button>
                </div>
                {panel}
              </>
            ) : summary}
          </aside>
        ) : null}
      </div>
      {bar}
      {!side ? (
        <Dialog open={Boolean(node)} onClose={() => setPicked("")} title={node ? nodeTitle(node) : ""} testID="node-sheet" sheet={isPhone ? true : undefined}>
          {panel}
        </Dialog>
      ) : null}
      {!side ? (
        <Dialog open={details && !node} onClose={() => setDetails(false)} title="Run details" testID="run-details-sheet" sheet={isPhone ? true : undefined}>
          {summary}
        </Dialog>
      ) : null}
    </div>
  )
}

export function RunScreen() {
  const flow = useFlow()
  const { id = "", node: wanted } = useLocalSearchParams<{ id: string; node?: string }>()
  // What an ended run set off goes on without it.
  const [ended, setEnded] = useState(false)
  const found = useResource<RunPayload>(flow.client, id ? `/runs/${encodeURIComponent(id)}` : null, ended ? runsKey(flow.live) : runKey(flow.live, id))
  const over = !!found.data?.run.ended_at
  useEffect(() => setEnded(over), [over])
  const run = found.data?.run
  if (run) return <RunView key={run.id} run={run} total={found.data!.usage_total} chain={found.data!.chain} wanted={wanted} />
  const all = <TextLink href="/runs">See all runs</TextLink>
  return (
    <div className="of-page">
      <div className="of-column">
        {!id ? <Empty title="No run picked" action={all} />
          : found.error?.status === 404 ? <Empty title={flow.hostRunning ? "Run not found" : "Run is queued"} body={flow.hostRunning ? "It may not have started yet, or its history was removed." : "It starts when a host is running. This page updates by itself."} action={all} />
          : found.error ? <LoadError error={found.error} /> : <Loading />}
      </div>
    </div>
  )
}
