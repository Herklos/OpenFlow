import { useState } from "react"
import { useLocalSearchParams } from "expo-router"
import { ScrollView, View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Card } from "../../../openboard/src/components/ui/card"
import { Dialog } from "../../../openboard/src/components/ui/dialog"
import { SkeletonList } from "../../../openboard/src/components/ui/feedback/skeleton"
import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { SegmentedControl } from "../../../openboard/src/components/ui/form/segmented-control"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import type { FlowNode } from "../../../../src/flow/types.ts"
import type { FlowPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { GraphView } from "../graph/graph-view"
import { nodeTitle, TYPE_NAMES, nodeDetail } from "../model/node-text.ts"
import { flowsKey } from "../model/stream.ts"
import { dim, LoadError, Problems, Row, TextLink } from "../ui/parts"
import { RunDialog } from "../ui/run-dialog"
import { RunRow } from "../ui/run-row"
import { Code, T } from "../ui/text"
import { useNow } from "../ui/use-now.ts"
import { YamlTab, type Draft } from "./yaml-tab"

type Tab = "graph" | "yaml" | "runs"

function Definition({ node }: { node: FlowNode }) {
  const { theme } = useTheme()
  const text = node.type === "agent" || node.type === "human" ? node.prompt : node.type === "script" ? node.run ?? node.file ?? "" : ""
  return (
    <View style={{ gap: theme.space[3] }}>
      <T step="row" color="ink2">{TYPE_NAMES[node.type]}, {nodeDetail(node)}</T>
      {node.description ? <T step="row">{node.description}</T> : null}
      {text ? <Code label={node.type === "script" ? "Command" : "Prompt"}>{text}</Code> : null}
    </View>
  )
}

export function FlowScreen() {
  const { theme } = useTheme()
  const { isPhone } = useViewport()
  const flow = useFlow()
  const { name = "" } = useLocalSearchParams<{ name: string }>()
  const found = useResource<FlowPayload>(flow.client, name ? `/flows/${encodeURIComponent(name)}` : null, flowsKey(flow.live))
  const [tab, setTab] = useState<Tab>("graph")
  const [running, setRunning] = useState(false)
  const [selected, setSelected] = useState("")
  const [draft, setDraft] = useState<Draft | null>(null)
  const now = useNow()
  const data = found.data
  const def = data?.flow.def
  const problems = data?.flow.problems ?? []
  const invalid = !def || problems.some((p) => p.severity === "error")
  const node = def?.nodes.find((n) => n.id === selected)
  const why = invalid ? "Fix the errors in this flow first." : flow.blocked
  const pad = theme.space[4]
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ padding: pad, gap: theme.space[3], borderBottomWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
        <Row wrap={false} gap={12}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T step="drawer" weight="700" level={1}>{def?.title ?? name}</T>
            {def?.description ? <T step="row" color="ink2" lines={isPhone ? 2 : 1}>{def.description}</T> : null}
          </View>
          <Button disabled={Boolean(why) || !data} style={dim(Boolean(why))} title={why || undefined} onPress={() => setRunning(true)}>Run</Button>
        </Row>
        <SegmentedControl<Tab> accessibilityLabel="View" value={tab} onChange={setTab} options={[{ value: "graph", label: "Graph" }, { value: "yaml", label: draft && draft.source !== draft.original ? "YAML, unsaved" : "YAML" }, { value: "runs", label: "Runs" }]} />
      </View>
      {found.error && !data ? <View style={{ padding: pad }}><LoadError error={found.error} /></View> : null}
      {!data && found.loading ? <View style={{ padding: pad }}><SkeletonList /></View> : null}
      {!name ? <EmptyState title="No flow picked" action={<TextLink href="/">See all flows</TextLink>} /> : null}
      {data && tab === "graph" ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          {problems.length ? <View style={{ padding: pad, maxHeight: 200 }}><ScrollView><Problems problems={problems} /></ScrollView></View> : null}
          {def ? <GraphView nodes={def.nodes} edges={def.edges} selected={selected} onSelect={setSelected} /> : <EmptyState title="No graph to show" body="The file cannot be read as a flow. Fix it in the YAML tab." />}
        </View>
      ) : null}
      {data && tab === "yaml" ? <YamlTab name={name} payload={data} draft={draft} setDraft={setDraft} /> : null}
      {data && tab === "runs" ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: pad }}>
          {data.runs.length ? <Card padding="compact" style={{ paddingHorizontal: 0, paddingVertical: 0 }}>{data.runs.map((run) => <RunRow key={run.id} run={run} now={now} showFlow={false} />)}</Card> : <EmptyState title="No runs yet" body="Press Run to start the first one." />}
        </ScrollView>
      ) : null}
      <Dialog open={Boolean(node)} onClose={() => setSelected("")} title={node ? nodeTitle(node) : ""} testID="definition">
        {node ? <Definition node={node} /> : null}
      </Dialog>
      <RunDialog key={String(running)} name={running ? name : ""} onClose={() => setRunning(false)} />
    </View>
  )
}
