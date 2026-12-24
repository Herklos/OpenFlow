import { useEffect, useState } from "react"
import { useLocalSearchParams } from "expo-router"
import { ScrollView, View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Dialog } from "../../../openboard/src/components/ui/dialog"
import { SkeletonList } from "../../../openboard/src/components/ui/feedback/skeleton"
import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { SegmentedControl } from "../../../openboard/src/components/ui/form/segmented-control"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import type { RunState } from "../../../../src/flow/types.ts"
import type { RunPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useResource } from "../api/use-resource.ts"
import { GraphView } from "../graph/graph-view"
import { elapsed } from "../model/format.ts"
import { nodeTitle } from "../model/node-text.ts"
import { isLive, runActions, type RunAction } from "../model/status.ts"
import { runKey } from "../model/stream.ts"
import { LoadError, Row, TextLink } from "../ui/parts"
import { StatusPill } from "../ui/status"
import { T } from "../ui/text"
import { useNow } from "../ui/use-now.ts"
import { NodePanel } from "./node-panel"
import { RunSummaryPanel } from "./run-summary"
import { Timeline } from "./timeline"

const ACTIONS: Record<RunAction, { label: string; done: string }> = {
  cancel: { label: "Cancel run", done: "Cancelling the run." },
  pause: { label: "Pause", done: "Pausing the run." },
  resume: { label: "Resume", done: "Resuming the run." },
  retry: { label: "Retry run", done: "Retrying the run." },
}

function Header({ run }: { run: RunState }) {
  const { theme } = useTheme()
  const flow = useFlow()
  const { send, busy, error } = useGesture()
  const now = useNow(isLive(run.status))
  const actions = runActions(run.status)
  return (
    <View style={{ gap: theme.space[2] }}>
      <Row gap={12}>
        <View style={{ flexGrow: 1, flexBasis: 220, minWidth: 0 }}>
          <T step="drawer" weight="700" level={1}>{run.title ?? run.flow}</T>
          <Row gap={10}>
            <StatusPill status={run.status} />
            <TextLink href={`/flow?name=${encodeURIComponent(run.flow)}`} step="meta">{run.flow}</TextLink>
            <T step="meta" color="ink3" mono>{run.id}</T>
            <T step="meta" color="ink2">{elapsed(run.started_at, run.ended_at, now)}</T>
          </Row>
        </View>
        <Row>
          {actions.map((action) => (
            <Button
              key={action}
              variant={action === "cancel" ? "ghost" : "secondary"}
              disabled={Boolean(flow.blocked)}
              title={flow.blocked || undefined}
              busy={busy === action}
              accessibilityLabel={flow.blocked ? `${ACTIONS[action].label}. ${flow.blocked}` : ACTIONS[action].label}
              onPress={() => { void send({ type: action, run: run.id }, ACTIONS[action].done) }}
            >
              {ACTIONS[action].label}
            </Button>
          ))}
        </Row>
      </Row>
      {run.error ? <T step="row" color="danger">{run.error.node ? `${run.error.node}: ` : ""}{run.error.message}</T> : null}
      {error ? <T step="row" color="danger" alert>{error}</T> : null}
    </View>
  )
}

const needsLook = (run: RunState): string =>
  Object.values(run.nodes).find((n) => n.status === "waiting" && n.request)?.id
  ?? Object.values(run.nodes).find((n) => n.status === "interrupted" || n.status === "failed")?.id
  ?? Object.values(run.nodes).find((n) => n.status === "running")?.id
  ?? ""

export function RunScreen() {
  const { theme } = useTheme()
  const { isPhone, width } = useViewport()
  // The side column needs room next to the graph; narrower screens get a sheet.
  const side = width >= 1024
  const flow = useFlow()
  const { id = "", node: wanted } = useLocalSearchParams<{ id: string; node?: string }>()
  const revision = runKey(flow.live, id)
  const found = useResource<RunPayload>(flow.client, id ? `/runs/${encodeURIComponent(id)}` : null, revision)
  const [tab, setTab] = useState<"graph" | "timeline">("graph")
  const [picked, setPicked] = useState<{ run: string; node: string } | null>(null)
  const run = found.data?.run
  // On a wide screen, open on the node that needs looking at; on a narrow one the graph comes first.
  useEffect(() => {
    if (!run || picked?.run === run.id) return
    if (wanted) setPicked({ run: run.id, node: wanted })
    else if (side) setPicked({ run: run.id, node: needsLook(run) })
  }, [run, side, wanted, picked?.run])
  const selected = run && picked?.run === run.id ? picked.node : ""
  const select = (node: string) => setPicked(run ? { run: run.id, node } : null)
  const node = run?.def.nodes.find((n) => n.id === selected)
  const state = run && node ? run.nodes[node.id] ?? { id: node.id, status: "pending" as const, visit: 0, attempts: [], children: [] } : null
  if (!run) {
    const missing = found.error?.status === 404
    return (
      <View style={{ padding: theme.space[4] }}>
        {!id ? <EmptyState title="No run picked" action={<TextLink href="/runs">See all runs</TextLink>} />
          : missing ? <EmptyState title={flow.hostRunning ? "Run not found" : "Run is queued"} body={flow.hostRunning ? "It may not have started yet, or its history was removed." : "It starts when a host is running. This page updates by itself."} action={<TextLink href="/runs">See all runs</TextLink>} />
          : found.error ? <LoadError error={found.error} /> : <SkeletonList />}
      </View>
    )
  }
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ padding: theme.space[4], gap: theme.space[3], borderBottomWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
        <Header run={run} />
        <SegmentedControl accessibilityLabel="View" value={tab} onChange={setTab} options={[{ value: "graph", label: "Graph" }, { value: "timeline", label: "Timeline" }]} />
      </View>
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {tab === "graph"
            ? <GraphView nodes={run.def.nodes} edges={run.def.edges} states={run.nodes} edgeStates={run.edges} selected={selected} onSelect={select} />
            : <Timeline key={run.id} run={run.id} revision={revision} onSelect={select} />}
        </View>
        {side ? (
          <View role="complementary" aria-label={node ? `Node ${node.id}` : "Run details"} style={{ width: 360, borderLeftWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
            <ScrollView contentContainerStyle={{ padding: theme.space[4], gap: theme.space[4] }}>
              {node && state ? (
                <>
                  <Row wrap={false}>
                    <View style={{ flex: 1, minWidth: 0 }}><T step="card" weight="700" level={2}>{nodeTitle(node)}</T></View>
                    <Button variant="ghost" size="sm" onPress={() => select("")}>Close</Button>
                  </Row>
                  <NodePanel key={`${run.id}/${node.id}`} run={run} node={node} state={state} />
                </>
              ) : <RunSummaryPanel run={run} />}
            </ScrollView>
          </View>
        ) : null}
      </View>
      {!side ? (
        <Dialog open={Boolean(node)} onClose={() => select("")} title={node ? nodeTitle(node) : ""} testID="node-sheet" asSheet className={isPhone ? "dialog flow-sheet" : "dialog"}>
          {node && state ? <NodePanel key={`${run.id}/${node.id}`} run={run} node={node} state={state} /> : null}
        </Dialog>
      ) : null}
    </View>
  )
}
