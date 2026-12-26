// One screen of a flow or of a domain: fetched, kept live, and drawn by its type. A dashboard block is the same
// thing, cut short.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useLocalSearchParams } from "expo-router"
import type { KindDef } from "../../../../src/flow/types.ts"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey, recordsKey } from "../model/stream.ts"
import { fromScreen } from "../records/model/records.ts"
import { RecordsTools } from "../records/list/records-tools"
import { RecordsView } from "../records/list/records-view"
import { askedWhere, useAskedFilters } from "../records/list/use-record-filters.ts"
import { Loading, LoadError } from "../ui/banner"
import { TextLink } from "../ui/text"
import { BoardView } from "./board-view"
import { CalendarView } from "./calendar-view"
import { ConnectorsView } from "./connectors-view"
import { DashboardView } from "./dashboard-view"
import { DocumentsView } from "./documents-view"
import { FiguresView } from "./figures-view"
import { FormView } from "./form-view"
import { GraphScreen } from "./graph-screen"
import { MetricsView } from "./metrics-view"
import { isMonth } from "./model/calendar.ts"
import { screenHref, trimScreen } from "./model/embed.ts"
import { NeedsView } from "./needs-view"
import { TableView } from "./table-view"
import { TimelineView } from "./timeline-view"
import "../styles/views-more.css"

type Owner = "flow" | "domain"
type Block = Extract<ScreenPayload, { type: "dashboard" }>["blocks"][number]
type Props = { owner: Owner; name: string; id: string; block?: Block }

/** A graph keeps the wheel for itself. In a block the wheel scrolls the page, and zooming needs Ctrl or ⌘. */
function BlockGraph({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation() }
    node?.addEventListener("wheel", wheel, { capture: true })
    return () => node?.removeEventListener("wheel", wheel, { capture: true })
  }, [node])
  return <div ref={setNode} className="of-block-graph">{children}</div>
}

function Body({ screen, block, stale, run, month }: { screen: ScreenPayload; block?: Block; stale: boolean; run?: string; month?: string }) {
  switch (screen.type) {
    case "board": return <BoardView screen={screen} />
    case "graph": return block ? <BlockGraph><GraphScreen screen={screen} /></BlockGraph> : <GraphScreen screen={screen} />
    case "timeline": return <TimelineView screen={screen} />
    case "table": return <TableView screen={screen} />
    case "needs": return <NeedsView screen={screen} />
    case "connectors": return <ConnectorsView screen={screen} />
    case "metrics": return <MetricsView screen={screen} />
    case "figures": return <FiguresView screen={screen} embedded={Boolean(block)} />
    case "form": return <FormView screen={screen} />
    case "records": {
      const data = fromScreen(screen)
      const view = <RecordsView data={data} month={month} embedded={block?.width} more={block ? screenHref(screen.owner, block) : undefined} />
      return block ? view : <><RecordsTools data={data} />{view}</>
    }
    case "documents": return <DocumentsView screen={screen} wanted={run} stale={stale} href={block ? screenHref(screen.owner, block) : undefined} />
    case "calendar": return <CalendarView screen={screen} wanted={month} embedded={block?.width} />
    // A dashboard holds no dashboard, so a block never gets here.
    case "dashboard": return block ? null : <DashboardView screen={screen} draw={(b) => <ScreenContent owner={screen.owner.kind} name={screen.owner.name} id={b.screen} block={b} />} />
  }
}

function Notice({ problems }: { problems: ScreenPayload["problems"] }) {
  const [first] = problems
  if (!first) return null
  return (
    <div className="of-banner failed" role="status">
      <span>{problems.length > 1 ? `${problems.length} problems on this screen. The first is at ` : "Problem at "}{first.path}: {first.message}</span>
    </div>
  )
}

/** The screen at `path`. While only the query changes, the last answer stays up so the page does not blink. */
function useScreen(path: string, query: string) {
  const flow = useFlow()
  const last = useRef<{ path: string; data: ScreenPayload }>(undefined)
  // Records change without a run: their screen watches them too.
  const records = last.current?.path === path && (last.current.data.type === "records" || last.current.data.type === "figures") ? `.${recordsKey(flow.live)}` : ""
  const found = useResource<ScreenPayload>(flow.client, path + query, flowsKey(flow.live) + records)
  if (found.data) last.current = { path, data: found.data }
  const screen = found.data ?? (last.current?.path === path ? last.current.data : undefined)
  return { screen, error: found.error, stale: !found.data && Boolean(screen) }
}

function ScreenContent({ owner, name, id, block }: Props) {
  const params = useLocalSearchParams<{ run?: string; month?: string }>()
  const month = isMonth(params.month) ? params.month : undefined
  // A block takes no document from the address: it only lists them.
  const run = block ? undefined : params.run || undefined
  const query = new URLSearchParams()
  if (run) query.set("run", run)
  if (month) query.set("month", month)
  const path = `/screens/${owner}/${encodeURIComponent(name)}/${encodeURIComponent(id)}`
  // The filters name fields of the kind, which the first answer brings.
  const [kind, setKind] = useState<KindDef>()
  const asked = useAskedFilters()
  const where = block ? undefined : askedWhere(kind, asked)
  if (where) query.set("where", where)
  const { screen, error, stale } = useScreen(path, query.size ? `?${query}` : "")
  const its = screen?.type === "records" ? fromScreen(screen).kind : undefined
  if (its && JSON.stringify(its) !== JSON.stringify(kind)) setKind(its)
  // A block sits in its Section, which names it already.
  const Frame = block ? "div" : "section"
  const shown = screen && block ? trimScreen(screen) : screen ? { screen, cut: false } : undefined
  return (
    <Frame className={block ? "of-block-body" : "of-view"} aria-label={block ? undefined : screen?.title ?? "Screen"} data-testid={screen ? `screen-${screen.type}` : undefined}>
      {error ? <LoadError error={error} /> : null}
      {!screen && !error ? <div className="of-view-scroll"><div className="of-column"><Loading lines={block ? 3 : 5} /></div></div> : null}
      {shown ? <><Notice problems={shown.screen.problems} /><Body screen={shown.screen} block={block} stale={stale} run={run} month={month} /></> : null}
      {shown?.cut && block ? <p className="of-block-more"><TextLink href={screenHref(shown.screen.owner, block)}>See all on {block.title}</TextLink></p> : null}
    </Frame>
  )
}

export function ScreenView(props: { owner: Owner; name: string; id: string }) {
  return <ScreenContent {...props} />
}
