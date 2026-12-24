import { useState } from "react"
import { Link } from "expo-router"
import { Pressable, View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Card } from "../../../openboard/src/components/ui/card"
import { SkeletonCard } from "../../../openboard/src/components/ui/feedback/skeleton"
import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { Page } from "../../../openboard/src/components/ui/layout/page"
import { Pill } from "../../../openboard/src/components/ui/pill"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowsPayload, FlowSummary } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { ago, plural } from "../model/format.ts"
import { flowsKey } from "../model/stream.ts"
import { LoadError, Row } from "../ui/parts"
import { RunDialog } from "../ui/run-dialog"
import { StatusText } from "../ui/status"
import { T } from "../ui/text"
import { useNow } from "../ui/use-now.ts"

function FlowCard({ item, onRun }: { item: FlowSummary; onRun: () => void }) {
  const { theme } = useTheme()
  const { blocked } = useFlow()
  const now = useNow()
  const errors = item.problems.filter((p) => p.severity === "error").length
  const warnings = item.problems.length - errors
  const why = !item.valid ? "Fix the errors in this flow first." : blocked
  return (
    <Card tone={item.valid ? undefined : "danger"}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: theme.space[3] }}>
        <View style={{ flex: 1, minWidth: 0, gap: theme.space[2] }}>
          <Link href={`/flow?name=${encodeURIComponent(item.name)}`} asChild>
            <Pressable accessibilityRole="link">
              <T step="card" weight="700" level={2}>{item.title ?? item.name}</T>
              {item.title ? <T step="meta" color="ink3" mono>{item.name}</T> : null}
            </Pressable>
          </Link>
          {item.description ? <T step="row" color="ink2" lines={2}>{item.description}</T> : null}
          <Row gap={12}>
            <T step="meta" color="ink2">{plural(item.nodes, "node")}</T>
            {item.runs.active ? <Pill tone="info">{`${item.runs.active} active`}</Pill> : null}
            {item.runs.waiting ? <Pill tone="warn">{`${item.runs.waiting} waiting for you`}</Pill> : null}
            {errors ? <Pill tone="danger">{plural(errors, "error")}</Pill> : null}
            {warnings ? <Pill tone="warn">{plural(warnings, "warning")}</Pill> : null}
            {item.triggers ? <T step="meta" color="ink3">scheduled</T> : null}
          </Row>
          {item.last ? (
            <Link href={`/run?id=${encodeURIComponent(item.last.id)}`} asChild>
              <Pressable accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: theme.space[2], flexWrap: "wrap", minHeight: 24 }}>
                <T step="meta" color="ink3">Last run</T>
                <StatusText status={item.last.status} />
                <T step="meta" color="ink3">{ago(item.last.created_at, now)}</T>
              </Pressable>
            </Link>
          ) : <T step="meta" color="ink3">Never run</T>}
        </View>
        <Button variant="secondary" disabled={Boolean(why)} title={why || undefined} accessibilityLabel={`Run ${item.name}${why ? `. ${why}` : ""}`} onPress={onRun}>Run</Button>
      </View>
    </Card>
  )
}

export function FlowsScreen() {
  const { theme } = useTheme()
  const flow = useFlow()
  const found = useResource<FlowsPayload>(flow.client, "/flows", flowsKey(flow.live))
  const [running, setRunning] = useState("")
  const flows = found.data?.flows
  return (
    <Page title="Flows">
      <View style={{ gap: theme.space[3] }}>
        {found.error ? <LoadError error={found.error} /> : null}
        {!flows && found.loading ? <><SkeletonCard /><SkeletonCard /></> : null}
        {flows && !flows.length ? <EmptyState title="No flows yet" body="Add a YAML file under .flows/flows/ and it shows up here." /> : null}
        {flows?.map((item) => <FlowCard key={item.name} item={item} onRun={() => setRunning(item.name)} />)}
      </View>
      <RunDialog key={running} name={running} onClose={() => setRunning("")} />
    </Page>
  )
}
