// /import?kind=: records of one kind from a file.
import { useRef } from "react"
import { useLocalSearchParams } from "expo-router"
import type { KindsPayload, RecordImportPayload } from "../../../../../src/flow/web/contract.ts"
import { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { Empty, Loading, LoadError } from "../../ui/banner"
import { TextLink } from "../../ui/text"
import { fromPlan, type ImportAnswer, type ImportAsk } from "../model/import.ts"
import { kindTitle } from "../model/records.ts"
import { ImportRecords } from "./import-records"

export function ImportScreen() {
  const flow = useFlow()
  const { kind: wanted = "" } = useLocalSearchParams<{ kind?: string }>()
  const found = useResource<KindsPayload>(flow.client, "/kinds", String(flow.live.flows))
  const kind = found.data?.kinds.find((k) => k.name === wanted)?.def
  // Writing confirms the plan that is on the page. The server refuses when the records moved on since.
  const token = useRef<string>(undefined)
  const ask = async ({ kind: name, text, map, key, write }: ImportAsk): Promise<ImportAnswer> => {
    const format = /^\s*[[{]/.test(text) ? "json" : "csv"
    const fields = map && Object.fromEntries(Object.entries(map).map(([column, field]) => [column, field ?? ""]))
    try {
      const plan = await flow.client.post<RecordImportPayload>("/records/import", { kind: name, text, format, map: fields, key, skip_invalid: true, ...(write ? { confirm: token.current } : {}) })
      token.current = plan.token
      if (write) flow.refresh()
      return fromPlan(plan, key)
    } catch (problem) {
      if (problem instanceof ApiError && problem.next) throw new Error(`${problem.message} ${problem.next}`)
      throw problem
    }
  }
  const list = kind ? `/records?kind=${encodeURIComponent(kind.name)}` : "/records"
  return (
    <div className="of-page">
      <div className="of-column">
        <div className="of-import-head">
          <h1>{kind ? `Import ${kindTitle(kind).toLowerCase()}` : "Import records"}</h1>
          <TextLink href={list}>{kind ? `All ${kindTitle(kind).toLowerCase()}` : "All records"}</TextLink>
        </div>
        {kind ? <ImportRecords key={kind.name} kind={kind} ask={ask} listHref={list} blocked={flow.blocked} /> : found.error ? <LoadError error={found.error} />
          : found.data ? <Empty title="No such kind of records" body="Open a list of records and choose Import there." /> : <Loading />}
      </div>
    </div>
  )
}
