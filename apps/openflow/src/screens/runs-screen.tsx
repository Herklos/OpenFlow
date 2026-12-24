import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"
import { Card } from "../../../openboard/src/components/ui/card"
import { SkeletonList } from "../../../openboard/src/components/ui/feedback/skeleton"
import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { Select } from "../../../openboard/src/components/ui/form/select"
import { Page } from "../../../openboard/src/components/ui/layout/page"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowsPayload, RunsPayload } from "../../../../src/flow/web/contract.ts"
import { query } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { isLive, RUN_STATUSES, statusLook } from "../model/status.ts"
import { flowsKey, runsKey } from "../model/stream.ts"
import { LoadError, Row } from "../ui/parts"
import { RunRow } from "../ui/run-row"
import { useNow } from "../ui/use-now.ts"

export function RunsScreen() {
  const { theme } = useTheme()
  const flow = useFlow()
  const router = useRouter()
  const params = useLocalSearchParams<{ flow?: string; status?: string }>()
  const name = params.flow ?? ""
  const status = params.status ?? ""
  const flows = useResource<FlowsPayload>(flow.client, "/flows", flowsKey(flow.live))
  const found = useResource<RunsPayload>(flow.client, `/runs${query({ flow: name, status, limit: 100 })}`, runsKey(flow.live))
  const runs = found.data?.runs
  const now = useNow(runs?.some((r) => isLive(r.status)) ?? false)
  const names = [...new Set([...(flows.data?.flows.map((f) => f.name) ?? []), ...(name ? [name] : [])])]
  const filter = (next: { flow?: string; status?: string }) => router.setParams({ flow: next.flow ?? name, status: next.status ?? status })
  return (
    <Page title="Runs">
      <View style={{ gap: theme.space[3] }}>
        <Row>
          <View style={{ flexGrow: 1, flexBasis: 160, maxWidth: 280, minWidth: 0 }}>
            <Select accessibilityLabel="Filter by flow" value={name} onChange={(value) => filter({ flow: value })} options={[{ value: "", label: "All flows" }, ...names.map((n) => ({ value: n, label: n }))]} />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 160, maxWidth: 280, minWidth: 0 }}>
            <Select accessibilityLabel="Filter by status" value={status} onChange={(value) => filter({ status: value })} options={[{ value: "", label: "Any status" }, ...RUN_STATUSES.map((s) => ({ value: s, label: statusLook(s).label }))]} />
          </View>
        </Row>
        {found.error ? <LoadError error={found.error} /> : null}
        {!runs && found.loading ? <SkeletonList rows={5} /> : null}
        {runs && !runs.length ? <EmptyState title={name || status ? "No runs match" : "No runs yet"} body={name || status ? "Change the filters to see more." : "Start one from the Flows screen."} /> : null}
        {runs?.length ? <Card style={{ paddingHorizontal: 0, paddingVertical: 0 }}>{runs.map((run) => <RunRow key={run.id} run={run} now={now} />)}</Card> : null}
      </View>
    </Page>
  )
}
