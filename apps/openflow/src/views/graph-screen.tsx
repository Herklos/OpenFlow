// A flow's stage, or a domain drawn the same way: flows as stops, calls and triggers as track.
import { useMemo } from "react"
import { useRouter } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { DomainGraphNode, ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlowDefs } from "../api/use-graphs.ts"
import { GraphView } from "../graph/graph-view"
import { Track } from "../graph/track"
import { usePanZoom } from "../graph/use-pan-zoom.ts"
import { plural } from "../model/format.ts"
import { placeLabels } from "../model/labels.ts"
import { layoutGraph, MARGIN, NODE_H, NODE_W_TB } from "../model/layout.ts"
import { walk } from "../model/walk.ts"
import { Empty, Loading } from "../ui/banner"
import { Button } from "../ui/button"
import { Status } from "../ui/status"
import { domainLinks, flowHref, linkText, nodeMark, stackLoose } from "./model/screens.ts"

type Graph = Extract<ScreenPayload, { type: "graph" }>

function FlowStage({ screen }: { screen: Extract<Graph, { level: "flow" }> }) {
  const router = useRouter()
  const def = useFlowDefs([screen.flow])[screen.flow]
  const marks = Object.fromEntries(screen.nodes.flatMap((node) => { const mark = nodeMark(node.runs); return mark ? [[node.id, mark]] : [] }))
  if (!def) return <div className="of-view-scroll"><div className="of-column"><Loading /></div></div>
  return <GraphView def={def} marks={marks} selected={null} onSelect={(picked) => { if (picked?.kind === "node") router.push(flowHref(screen.flow)) }} />
}

function FlowStop({ node }: { node: DomainGraphNode }) {
  const { runs } = node
  const state = runs.waiting ? "waiting" : runs.active ? "running" : ""
  return (
      <span className="of-stop-text">
        <span className="of-stop-title">{node.title ?? node.id}</span>
        <span className="of-stop-sub">
          {runs.waiting ? <Status status="waiting" size={12} label={`${runs.waiting} waiting`} /> : null}
          {runs.active ? <Status status="running" size={12} label={`${runs.active} running`} /> : null}
          {!state && runs.failed ? <Status status="failed" size={12} label={`${runs.failed} failed`} /> : null}
          <span>{node.valid ? node.external ? "Outside this domain" : plural(runs.total, "run") : "Does not load"}</span>
        </span>
      </span>
  )
}

function DomainStage({ screen }: { screen: Extract<Graph, { level: "domain" }> }) {
  const router = useRouter()
  const { isPhone } = useViewport()
  const direction = isPhone ? "tb" : "lr"
  const links = useMemo(() => domainLinks(screen.nodes.map((n) => n.id), screen.edges), [screen.nodes, screen.edges])
  const layout = useMemo(() => {
    if (!isPhone) return layoutGraph(screen.nodes, links, direction)
    const linked = new Set(links.flatMap((e) => [e.from, e.to]))
    const drawn = layoutGraph(screen.nodes.filter((n) => linked.has(n.id)), links, direction)
    return stackLoose(drawn, screen.nodes.filter((n) => !linked.has(n.id)).map((n) => n.id), { width: NODE_W_TB, height: NODE_H, gap: 24, margin: MARGIN })
  }, [screen.nodes, links, direction, isPhone])
  const pan = usePanZoom(layout, layout.boxes.find((b) => b.rank === 0), {}, false)
  const byId = new Map(screen.nodes.map((n) => [n.id, n]))
  const edges = new Map(links.map((e) => [e.id, e]))
  const labels = placeLabels(layout, (id) => linkText(edges.get(id)!))
  const lit = Object.fromEntries(links.map((e) => [e.id, { status: e.count ? "taken" as const : "pending" as const, loops: 0 }]))
  if (!screen.nodes.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No flows to draw" /></div></div>
  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = (e.target as HTMLElement).dataset.node
    if (!at || !e.key.startsWith("Arrow")) return
    const next = walk(layout, links, at, e.key)
    e.preventDefault()
    if (next) pan.node?.querySelector<HTMLElement>(`[data-node="${next}"]`)?.focus()
  }
  return (
    <div ref={pan.ref} className={`of-stage ${direction}`} role="group" aria-label="Flows of this domain. Arrow keys walk the track, Enter opens a flow, plus and minus zoom, 0 fits." tabIndex={0} data-testid="graph" onKeyDown={onKeyDown}>
      <div className="of-world" style={{ width: layout.width, height: layout.height, transform: `translate(${pan.view.x}px, ${pan.view.y}px) scale(${pan.view.scale})` }}>
        <Track layout={layout} state={lit} onSelect={() => {}} onHover={() => {}} />
        {labels.map((label) => <span key={label.id} className={`of-label static${label.vertical ? " vertical" : ""}${edges.get(label.id)!.count ? " lit" : ""}`} style={{ left: label.x, top: label.y }}>{linkText(edges.get(label.id)!)}</span>)}
        {layout.boxes.map((box) => {
          const node = byId.get(box.id)!
          const state = node.runs.waiting ? " run st-waiting" : node.runs.active ? " run st-running" : ""
          return (
            <div key={box.id} className="of-stop-place" style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
              <button type="button" className={`of-stop${state}${node.external ? " external" : ""}`} data-node={box.id} data-testid={`flow-${box.id}`} title={node.title ?? node.id} onClick={() => router.push(flowHref(box.id))} onFocus={() => pan.reveal(box)}>
                <FlowStop node={node} />
              </button>
            </div>
          )
        })}
        {/* The track is drawn for the eye; this says the same to a screen reader. */}
        <ul className="of-hidden" aria-label="Links between flows">
          {links.map((link) => <li key={link.id}>{byId.get(link.from)?.title ?? link.from} {linkText(link)} {byId.get(link.to)?.title ?? link.to}</li>)}
        </ul>
      </div>
      <div className="of-stage-tools" data-controls="" style={{ right: 12, bottom: 12 }}>
        <Button kind="quiet" small label="Zoom out" onPress={() => pan.zoom(1 / 1.25)}>−</Button>
        <Button kind="quiet" small label="Zoom in" onPress={() => pan.zoom(1.25)}>+</Button>
        <Button kind="quiet" small label="Fit the graph" onPress={pan.fit}>Fit</Button>
      </div>
    </div>
  )
}

export function GraphScreen({ screen }: { screen: Graph }) {
  return screen.level === "flow" ? <FlowStage screen={screen} /> : <DomainStage screen={screen} />
}
