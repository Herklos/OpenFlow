// One screen of a flow or of a domain: fetched, kept live, and drawn by its type.
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { Loading, LoadError } from "../ui/banner"
import { BoardView } from "./board-view"
import { ConnectorsView } from "./connectors-view"
import { GraphScreen } from "./graph-screen"
import { MetricsView } from "./metrics-view"
import { NeedsView } from "./needs-view"
import { TableView } from "./table-view"
import { TimelineView } from "./timeline-view"

function Body({ screen }: { screen: ScreenPayload }) {
  switch (screen.type) {
    case "board": return <BoardView screen={screen} />
    case "graph": return <GraphScreen screen={screen} />
    case "timeline": return <TimelineView screen={screen} />
    case "table": return <TableView screen={screen} />
    case "needs": return <NeedsView screen={screen} />
    case "connectors": return <ConnectorsView screen={screen} />
    case "metrics": return <MetricsView screen={screen} />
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

export function ScreenView({ owner, name, id }: { owner: "flow" | "domain"; name: string; id: string }) {
  const flow = useFlow()
  const found = useResource<ScreenPayload>(flow.client, `/screens/${owner}/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, flowsKey(flow.live))
  const screen = found.data
  return (
    <section className="of-view" aria-label={screen?.title ?? "Screen"} data-testid={screen ? `screen-${screen.type}` : undefined}>
      {found.error ? <LoadError error={found.error} /> : null}
      {!screen && !found.error ? <div className="of-view-scroll"><div className="of-column"><Loading lines={5} /></div></div> : null}
      {screen ? <><Notice problems={screen.problems} /><Body screen={screen} /></> : null}
    </section>
  )
}
