import { useEffect, useState } from "react"
import { useLocalSearchParams } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { RunState } from "../../../../src/flow/types.ts"
import type { RunPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useNow } from "../api/use-now.ts"
import { useResource } from "../api/use-resource.ts"
import { GraphView } from "../graph/graph-view"
import { elapsed } from "../model/format.ts"
import { nodeTitle } from "../model/node-text.ts"
import { isLive, runActions, type RunAction } from "../model/status.ts"
import { runKey } from "../model/stream.ts"
import { useReplay } from "../replay/index"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Status } from "../ui/status"
import { Text, TextLink } from "../ui/text"
import { NodePanel } from "./node-panel"
import { RunSummaryPanel } from "./run-summary"

const ACTIONS: Record<RunAction, { label: string; done: string }> = {
  cancel: { label: "Cancel run", done: "Cancelling the run." },
  pause: { label: "Pause", done: "Pausing the run." },
  resume: { label: "Resume", done: "Resuming the run." },
  retry: { label: "Retry run", done: "Retrying the run." },
}

function Header({ run }: { run: RunState }) {
  const flow = useFlow()
  const { send, busy, error } = useGesture()
  const now = useNow(isLive(run.status))
  const actions = runActions(run.status)
  return (
    <div className="of-bar">
      <div className="name">
        <h1>{run.title ?? run.def.title ?? run.flow}</h1>
        <div className="meta">
          <Status status={run.status} />
          <span>{elapsed(run.started_at, run.ended_at, now)}</span>
          <TextLink href={`/flow?name=${encodeURIComponent(run.flow)}`}>{run.flow}</TextLink>
          <span className="id">{run.id}</span>
        </div>
        {run.error ? <Text size={13} tone="failed">{run.error.node ? `${run.error.node}: ` : ""}{run.error.message}</Text> : null}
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
            onPress={() => { void send({ type: action, run: run.id }, ACTIONS[action].done) }}
          >
            {ACTIONS[action].label}
          </Button>
        ))}
      </div>
    </div>
  )
}

const needsLook = (run: RunState): string =>
  Object.values(run.nodes).find((n) => n.status === "waiting" && n.request)?.id
  ?? Object.values(run.nodes).find((n) => n.status === "interrupted" || n.status === "failed")?.id
  ?? Object.values(run.nodes).find((n) => n.status === "running")?.id
  ?? ""

function RunView({ run, wanted }: { run: RunState; wanted?: string }) {
  const { isPhone, width } = useViewport()
  // The side column needs room next to the graph; narrower screens get a sheet.
  const side = width >= 1024
  const { shown, at, bar } = useReplay(run)
  // `undefined`: nothing picked yet, so a wide screen follows the stop that needs looking at.
  const [picked, setPicked] = useState<string | undefined>(wanted)
  useEffect(() => { if (wanted) setPicked(wanted) }, [wanted])
  const selected = picked ?? (side ? needsLook(shown) : "")
  const node = run.def.nodes.find((n) => n.id === selected)
  const state = node ? shown.nodes[node.id] ?? { id: node.id, status: "pending" as const, visit: 0, attempts: [], children: [] } : null
  const panel = node && state ? <NodePanel key={`${run.id}/${node.id}`} run={shown} node={node} state={state} past={at !== null} /> : null
  return (
    <div className="of-screen">
      <Header run={run} />
      <div className="of-split">
        <GraphView def={run.def} run={shown} selected={node ? { kind: "node", id: node.id } : null} onSelect={(next) => setPicked(next?.kind === "node" ? next.id : "")} />
        {side ? (
          <aside className="of-inspector" aria-label={node ? `Step ${node.id}` : "Run details"}>
            {node ? (
              <>
                <div className="of-inspector-head">
                  <h2>{nodeTitle(node)}</h2>
                  <Button kind="quiet" small onPress={() => setPicked("")}>Close</Button>
                </div>
                {panel}
              </>
            ) : <RunSummaryPanel run={shown} />}
          </aside>
        ) : null}
      </div>
      {bar}
      {!side ? (
        <Dialog open={Boolean(node)} onClose={() => setPicked("")} title={node ? nodeTitle(node) : ""} testID="node-sheet" sheet={isPhone ? true : undefined}>
          {panel}
        </Dialog>
      ) : null}
    </div>
  )
}

export function RunScreen() {
  const flow = useFlow()
  const { id = "", node: wanted } = useLocalSearchParams<{ id: string; node?: string }>()
  const found = useResource<RunPayload>(flow.client, id ? `/runs/${encodeURIComponent(id)}` : null, runKey(flow.live, id))
  const run = found.data?.run
  if (run) return <RunView key={run.id} run={run} wanted={wanted} />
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
