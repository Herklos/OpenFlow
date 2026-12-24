import { useLocalSearchParams, useRouter } from "expo-router"
import type { FlowsPayload, RunsPayload } from "../../../../src/flow/web/contract.ts"
import { query } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { sortByTitle } from "../model/groups.ts"
import { RUN_STATUSES, statusLook } from "../model/status.ts"
import { flowsKey, runsKey } from "../model/stream.ts"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Select } from "../ui/select"
import { RunTable } from "./run-table"

export function RunsScreen() {
  const flow = useFlow()
  const router = useRouter()
  const params = useLocalSearchParams<{ flow?: string; status?: string }>()
  const name = params.flow ?? ""
  const status = params.status ?? ""
  const flows = useResource<FlowsPayload>(flow.client, "/flows", flowsKey(flow.live))
  const found = useResource<RunsPayload>(flow.client, `/runs${query({ flow: name, status, limit: 100 })}`, runsKey(flow.live))
  const runs = found.data?.runs
  const known = flows.data?.flows ?? []
  const choices = sortByTitle(name && !known.some((f) => f.name === name) ? [...known, { name, title: undefined }] : known)
  const filter = (next: { flow?: string; status?: string }) => router.setParams({ flow: next.flow ?? name, status: next.status ?? status })
  return (
    <div className="of-page">
      <div className="of-column wide">
        <div className="of-section-head">
          <h1>Runs</h1>
          <div className="filter"><Select label="Filter by flow" value={name} onChange={(value) => filter({ flow: value })} options={[{ value: "", label: "All flows" }, ...choices.map((f) => ({ value: f.name, label: f.title ? `${f.title} (${f.name})` : f.name }))]} /></div>
          <div className="filter"><Select label="Filter by status" value={status} onChange={(value) => filter({ status: value })} options={[{ value: "", label: "Any status" }, ...RUN_STATUSES.map((s) => ({ value: s, label: statusLook(s).label }))]} /></div>
        </div>
        {found.error ? <LoadError error={found.error} /> : null}
        {!runs && found.loading ? <Loading lines={6} /> : null}
        {runs && !runs.length ? (
          <Empty
            title={name || status ? "No runs match these filters" : "No runs yet"}
            body={name || status ? undefined : "Start a flow from Overview and it is listed here."}
            action={name || status ? <Button onPress={() => filter({ flow: "", status: "" })}>Show all runs</Button> : <Button onPress={() => router.push("/")}>Go to Overview</Button>}
          />
        ) : null}
        {runs?.length ? <RunTable runs={runs} /> : null}
      </div>
    </div>
  )
}
