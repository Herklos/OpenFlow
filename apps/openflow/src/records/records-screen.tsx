// /records?kind=&view=&q=&month=: the kinds, or the records of one.
import { useEffect, useRef, useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { KindDef, RecordView } from "../../../../src/flow/types.ts"
import type { KindsPayload, RecordsPayload } from "../../../../src/flow/web/contract.ts"
import { query } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { sortByTitle } from "../model/groups.ts"
import { recordsKey } from "../model/stream.ts"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { Segmented } from "../ui/segmented"
import { TextLink } from "../ui/text"
import { isMonth } from "../views/model/calendar.ts"
import { KindList } from "./kind-list"
import { useDebounced } from "./link-picker"
import { dateField, defaultColumns, kindTitle, selfLink } from "./model/records.ts"
import { NewRecord } from "./new-record"
import { RecordsView } from "./records-view"
import "../styles/records.css"

const VIEW_NAMES: Record<RecordView, string> = { board: "Board", table: "Table", calendar: "Calendar", tree: "Tree" }

function KindScreen({ kind }: { kind: KindDef }) {
  const flow = useFlow()
  const router = useRouter()
  const params = useLocalSearchParams<{ view?: string; q?: string; month?: string }>()
  const views: RecordView[] = ["board", "table", ...(dateField(kind) ? ["calendar" as const] : []), ...(selfLink(kind) ? ["tree" as const] : [])]
  const view = views.find((v) => v === params.view) ?? "board"
  const q = params.q ?? ""
  const [text, setText] = useState(q)
  const typed = useDebounced(text, 300)
  useEffect(() => { if (typed !== q) router.setParams({ q: typed || undefined }) }, [typed])
  const [adding, setAdding] = useState(false)
  const found = useResource<RecordsPayload>(flow.client, `/records${query({ kind: kind.name, q })}`, recordsKey(flow.live))
  // While only the search changes, the last answer stays up so the page does not blink.
  const last = useRef<RecordsPayload>(undefined)
  if (found.data) last.current = found.data
  const data = found.data ?? last.current
  const title = kindTitle(kind)
  const add = <Button kind="primary" disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => setAdding(true)}>New {kind.name}</Button>
  return (
    <div className="of-screen">
      <div className="of-bar of-rec-bar">
        <div className="name">
          <h1>{title}</h1>
          <div className="meta"><TextLink href="/records">All records</TextLink>{kind.description ? <span>{kind.description}</span> : null}</div>
        </div>
        <div className="tools">
          <Segmented label="View" value={view} onChange={(next) => router.setParams({ view: next })} options={views.map((v) => ({ value: v, label: VIEW_NAMES[v] }))} />
          <div className="search"><Input label={`Search ${title.toLowerCase()}`} placeholder="Search" value={text} onChange={setText} /></div>
          {add}
        </div>
      </div>
      {found.error ? <LoadError error={found.error} /> : null}
      {data?.problems.length ? (
        <ul className="of-rec-problems" aria-label="Problems">
          {data.problems.map((p) => <li key={p.file}>Problem in {p.file}: {p.message}</li>)}
        </ul>
      ) : null}
      {!data && !found.error ? <div className="of-view-scroll"><div className="of-column"><Loading lines={5} /></div></div> : null}
      {data && !data.records.length ? (
        <div className="of-view-scroll"><div className="of-column">
          {q ? <Empty title="Nothing matches" body="Try other words." action={<Button onPress={() => setText("")}>Clear the search</Button>} />
            : <Empty title={`No ${title.toLowerCase()} yet`} body="Add the first one here, or let a flow write them." action={add} />}
        </div></div>
      ) : null}
      {data?.records.length ? (
        <RecordsView
          key={`${kind.name} ${view}`}
          month={isMonth(params.month) ? params.month : undefined}
          data={{ kind, view, group_by: view === "tree" ? selfLink(kind) ?? "status" : "status", date_field: dateField(kind), columns: defaultColumns(kind), records: data.records, total: data.total, refs: data.refs }}
        />
      ) : null}
      <NewRecord kind={kind} open={adding} onClose={() => setAdding(false)} />
    </div>
  )
}

export function RecordsScreen() {
  const flow = useFlow()
  const { kind: wanted = "" } = useLocalSearchParams<{ kind?: string }>()
  const found = useResource<KindsPayload>(flow.client, "/kinds?counts=1", `${recordsKey(flow.live)}.${flow.live.flows}`)
  const kinds = found.data?.kinds
  const chosen = kinds?.find((k) => k.name === wanted)
  if (chosen?.def) return <KindScreen key={chosen.name} kind={chosen.def} />
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-records">
          <div className="of-section-head"><h1 id="h-records">Records</h1></div>
          {found.error ? <LoadError error={found.error} /> : null}
          {!kinds && !found.error ? <Loading /> : null}
          {kinds && wanted ? <p className="of-note" role="status">There is no kind called {wanted} that can be shown. Pick one below.</p> : null}
          {kinds ? <KindList kinds={sortByTitle(kinds.map((k) => ({ ...k, title: k.def?.title })))} /> : null}
        </section>
      </div>
    </div>
  )
}
