// /records?kind=&view=&q=&month=: the kinds, or the records of one.
import { useEffect, useRef, useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { KindDef, RecordView } from "../../../../src/flow/types.ts"
import type { KindsPayload, RecordsPayload } from "../../../../src/flow/web/contract.ts"
import { query } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { FilterButton, FilterPanel, useFilterPanel } from "../blocks/filters"
import { sortByTitle } from "../model/groups.ts"
import { recordsKey } from "../model/stream.ts"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { Segmented } from "../ui/segmented"
import { TextLink } from "../ui/text"
import { isMonth, localDay, monthOf } from "../views/model/calendar.ts"
import { KindList } from "./kind-list"
import { CreateKind } from "../kind-edit/create-kind"
import { KindEditScreen } from "../kind-edit/kind-editor"
import { RecordProblems } from "./record-problems"
import { useDebounced } from "./link-picker"
import { ColumnPicker } from "./list/column-picker"
import { columnId, dateField, kindTitle, kindWord, selfLink, tableColumns } from "./model/records.ts"
import { eachDate, repeatsOn } from "./model/repeats.ts"
import { Duplicates } from "./merge/duplicates"
import { NewRecord } from "./new-record"
import { RecordsView } from "./list/records-view"
import { askedWhere, useAskedFilters, useRecordFilters } from "./list/use-record-filters.ts"
import "../styles/records/records.css"

const VIEW_NAMES: Record<RecordView, string> = { board: "Board", table: "Table", calendar: "Calendar", tree: "Tree" }

function KindScreen({ kind }: { kind: KindDef }) {
  const flow = useFlow()
  const router = useRouter()
  const params = useLocalSearchParams<{ view?: string; q?: string; month?: string; cols?: string }>()
  const views: RecordView[] = ["board", "table", ...(dateField(kind) ? ["calendar" as const] : []), ...(selfLink(kind) ? ["tree" as const] : [])]
  const view = views.find((v) => v === params.view) ?? "board"
  const q = params.q ?? ""
  const [text, setText] = useState(q)
  const typed = useDebounced(text, 300)
  useEffect(() => { if (typed !== q) router.setParams({ q: typed || undefined }) }, [typed])
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState(false)
  const month = isMonth(params.month) ? params.month : undefined
  const date = dateField(kind)
  const asked = useAskedFilters()
  const where = askedWhere(kind, asked)
  const found = useResource<RecordsPayload>(flow.client, `/records${query({ kind: kind.name, q, where, view, ...(view === "calendar" ? { date, month: month ?? monthOf(localDay(new Date())) } : {}) })}`, recordsKey(flow.live))
  // While only the search changes, the last answer stays up so the page does not blink.
  const last = useRef<RecordsPayload>(undefined)
  if (found.data) last.current = found.data
  const data = found.data ?? last.current
  const filters = useRecordFilters(kind, data?.records ?? [], data?.refs ?? {})
  const panel = useFilterPanel()
  const cols = tableColumns(kind, data?.records ?? [], params.cols?.split(","))
  const title = kindTitle(kind)
  // The list has a record once. A calendar has it on each of its dates.
  const rows = view === "calendar" && date && repeatsOn(kind, date) ? eachDate(kind, data?.records ?? [], month ?? monthOf(localDay(new Date()))) : data?.records ?? []
  const add = <Button kind="primary" disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => setAdding(true)}>New {kindWord(kind.name)}</Button>
  return (
    <div className="of-screen">
      <div className="of-bar of-rec-bar">
        <div className="name">
          <h1>{title}</h1>
          <div className="meta"><TextLink href="/records">All records</TextLink><TextLink href={`/records?kind=${encodeURIComponent(kind.name)}&edit=1`}>Edit the kind</TextLink><Duplicates kind={kind} />{kind.description ? <span>{kind.description}</span> : null}</div>
        </div>
        <div className="tools">
          <Segmented label="View" value={view} onChange={(next) => router.setParams({ view: next })} options={views.map((v) => ({ value: v, label: VIEW_NAMES[v] }))} />
          <div className="search"><Input label={`Search ${title.toLowerCase()}`} placeholder="Search" value={text} onChange={setText} /></div>
          {filters.mine ? <Button pressed={filters.mine.on} onPress={filters.mine.toggle}>Mine</Button> : null}
          <FilterButton open={panel.open} count={filters.words.length} controls={panel.id} onPress={panel.toggle} />
          {view === "table" ? <Button onPress={() => setPicking(true)}>Columns</Button> : null}
          <TextLink href={`/import?kind=${encodeURIComponent(kind.name)}`}>Import</TextLink>
          {add}
        </div>
      </div>
      <FilterPanel id={panel.id} open={panel.open} fields={filters.fields} value={filters.value} words={filters.words} onChange={filters.change} />
      {found.error ? <LoadError error={found.error} /> : null}
      {data ? <RecordProblems kind={kind} problems={data.problems} /> : null}
      {!data && !found.error ? <div className="of-view-scroll"><div className="of-column"><Loading lines={5} /></div></div> : null}
      {data && !data.total ? (
        <div className="of-view-scroll"><div className="of-column">
          {q ? <Empty title="Nothing matches" body="Try other words." action={<Button onPress={() => setText("")}>Clear the search</Button>} />
            : where ? <Empty title={`No ${title.toLowerCase()} match the filters`} action={<Button onPress={filters.clear}>Clear the filters</Button>} />
            : <Empty title={`No ${title.toLowerCase()} yet`} body="Add the first one here, import a file, or let a flow write them." action={add} />}
        </div></div>
      ) : null}
      {data?.total ? (
        <RecordsView
          key={`${kind.name} ${view}`}
          month={month}
          data={{ kind, view, group_by: view === "tree" ? selfLink(kind) ?? "status" : "status", date_field: date, columns: view === "table" ? cols.shown : tableColumns(kind, data.records).shown.slice(0, 5), records: rows, total: data.total, cut: data.cut, counts: data.counts && Object.fromEntries(Object.entries(data.counts).map(([id, n]) => [columnId(id), n])), refs: data.refs }}
        />
      ) : null}
      <ColumnPicker kind={kind} open={picking} all={cols.all} shown={cols.shown} onChange={(next) => router.setParams({ cols: next.join(",") || undefined })} onClose={() => setPicking(false)} />
      <NewRecord kind={kind} start={filters.start} open={adding} onClose={() => setAdding(false)} />
    </div>
  )
}

export function RecordsScreen() {
  const flow = useFlow()
  const router = useRouter()
  const { kind: wanted = "", edit } = useLocalSearchParams<{ kind?: string; edit?: string }>()
  const [making, setMaking] = useState(false)
  const found = useResource<KindsPayload>(flow.client, "/kinds?counts=1", `${recordsKey(flow.live)}.${flow.live.flows}`)
  const kinds = found.data?.kinds
  const chosen = kinds?.find((k) => k.name === wanted)
  if (chosen && edit) return <KindEditScreen name={chosen.name} onExit={() => (chosen.def ? router.setParams({ edit: undefined }) : router.replace("/records"))} />
  if (chosen?.def) return <KindScreen key={chosen.name} kind={chosen.def} />
  const create = <Button disabled={Boolean(flow.locked)} title={flow.locked || undefined} onPress={() => setMaking(true)}>New kind of record</Button>
  return (
    <div className="of-page">
      <div className="of-column">
        <section aria-labelledby="h-records">
          <div className="of-section-head"><h1 id="h-records">Records</h1>{kinds?.length ? create : null}</div>
          {found.error ? <LoadError error={found.error} /> : null}
          {!kinds && !found.error ? <Loading /> : null}
          {kinds && wanted ? <p className="of-note" role="status">There is no kind called {wanted} that can be shown. Pick one below.</p> : null}
          {kinds ? <KindList kinds={sortByTitle(kinds.map((k) => ({ ...k, title: k.def?.title })))} create={create} /> : null}
        </section>
      </div>
      <CreateKind key={String(making)} open={making} kinds={kinds ?? []} onClose={() => setMaking(false)} />
    </div>
  )
}
