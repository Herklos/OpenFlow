import { useEffect, useMemo, useRef, useState } from "react"
import { useViewport } from "../../../openboard/src/theme"
import { placeLabels, labelSpot } from "../model/labels.ts"
import { layoutGraph, type Box } from "../model/layout.ts"
import { edgeText, edgeTitle } from "../model/node-text.ts"
import { enter, walk } from "../model/walk.ts"
import type { StageProps } from "./contract.ts"
import { stopOf } from "./focus.ts"
import { StageTools } from "./stage-tools"
import { Stop } from "./stop"
import { Track } from "./track"
import { useGestures } from "./use-gestures.ts"
import { usePanZoom } from "./use-pan-zoom.ts"

/** The stop a person wants to see first: where work is waiting or happening, or else the start. */
function focusOf(boxes: Box[], run: StageProps["run"]): Box | undefined {
  const at = (statuses: string[]) => boxes.find((b) => statuses.includes(run?.nodes[b.id]?.status ?? ""))
  return at(["waiting", "interrupted"]) ?? at(["running", "retrying"]) ?? at(["failed"]) ?? [...boxes].sort((a, b) => a.rank - b.rank || a.row - b.row)[0]
}

export function GraphView({ def, run, marks, selected, onSelect, edit, problems, inset = {} }: StageProps) {
  const { isPhone } = useViewport()
  const direction = isPhone ? "tb" : "lr"
  const layout = useMemo(() => layoutGraph(def.nodes, def.edges, direction), [def.nodes, def.edges, direction])
  const focus = focusOf(layout.boxes, run)
  const pan = usePanZoom(layout, focus, inset, Boolean(edit))
  const gestures = useGestures({ edit, view: pan.view, frame: pan.node, boxes: layout.boxes, offset: layout.offset })
  const [hovered, setHovered] = useState("")

  const offset = useRef(layout.offset)
  useEffect(() => {
    const by = { x: layout.offset.x - offset.current.x, y: layout.offset.y - offset.current.y }
    offset.current = layout.offset
    if (by.x || by.y) pan.nudge(by.x, by.y)
  }, [layout.offset.x, layout.offset.y])
  // The picked stop stays in sight when the inspector opens or the frame changes size.
  const picked = selected?.kind === "node" ? layout.boxes.find((b) => b.id === selected.id) : undefined
  useEffect(() => { if (picked) pan.reveal(picked) }, [picked?.id, inset.right, inset.bottom, pan.node?.clientWidth, pan.node?.clientHeight])

  const byId = new Map(def.nodes.map((node) => [node.id, node]))
  const edges = new Map(def.edges.map((edge) => [edge.id, edge]))
  const boxes = layout.boxes.map((box) => (gestures.drag?.id === box.id ? { ...box, x: box.x + gestures.drag.dx, y: box.y + gestures.drag.dy } : box))
  const boxOrder = [...boxes].sort((a, b) => a.rank - b.rank || a.row - b.row)
  // While a stop is dragged its track follows it.
  const drawn = gestures.drag
    ? layoutGraph(def.nodes.map((n) => { const b = boxes.find((box) => box.id === n.id)!; return { ...n, ui: { x: b.x - layout.offset.x, y: b.y - layout.offset.y } } }), def.edges, direction)
    : layout
  const shift = gestures.drag ? { x: layout.offset.x - drawn.offset.x, y: layout.offset.y - drawn.offset.y } : { x: 0, y: 0 }

  const words = (id: string) => edgeText(edges.get(id)!, run?.edges[id]?.loops)
  /** What a picked or pointed-at line says in full: its label, condition or loop. A plain line says nothing. */
  const detailOf = (id: string) => {
    const edge = edges.get(id)!
    const loops = run?.edges[id]?.loops
    return [edge.label, edge.when ? `when ${edge.when}` : edge.on === "success" ? "" : `on ${edge.on}`, edge.loop ? (loops ? `${loops} of ${edge.loop.max} loops` : `at most ${edge.loop.max} loops`) : ""].filter(Boolean).join(", ")
  }
  const chosen = selected?.kind === "edge" ? selected.id : ""
  const open = new Set([chosen, hovered].filter(Boolean))
  const labels = placeLabels(drawn, words).filter((label) => !open.has(label.id))
  const full = drawn.routes.filter((route) => open.has(route.id) && detailOf(route.id))

  const select = (next: StageProps["selected"]) => { if (!gestures.dragged.current) onSelect(next) }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    const itself = e.target === e.currentTarget
    const at = (e.target as HTMLElement).dataset.node ?? (selected?.kind === "node" ? selected.id : "")
    if (e.key === "Escape" && selected) { e.preventDefault(); onSelect(null) }
    else if ((e.key === "Delete" || e.key === "Backspace") && edit && selected) { e.preventDefault(); edit.onDelete(selected) }
    else if (itself && (e.key === "Enter" || e.key.startsWith("Arrow"))) {
      const first = enter(layout, selected?.kind === "node" ? selected.id : "")
      e.preventDefault()
      if (!first) return
      stopOf(pan.node, first)?.focus()
      if (e.key === "Enter") onSelect({ kind: "node", id: first })
    } else if (e.key.startsWith("Arrow") && at) {
      const next = walk(layout, def.edges, at, e.key)
      e.preventDefault()
      if (!next) return
      stopOf(pan.node, next)?.focus()
      if (selected) onSelect({ kind: "node", id: next })
    }
  }

  const wireFrom = gestures.wire ? boxes.find((b) => b.id === gestures.wire!.from) : undefined
  return (
    <div
      ref={pan.ref}
      className={`of-stage ${direction}${edit ? " editing" : ""}${gestures.wire ? " wiring" : ""}`}
      role="group"
      aria-label="Flow graph. Arrow keys walk the track, with Shift they move the picture, Enter opens a stop, plus and minus zoom, 0 fits."
      tabIndex={0}
      data-testid="graph"
      onKeyDown={onKeyDown}
      onClick={(e) => { if (e.target === e.currentTarget && selected) select(null) }}
    >
      <div className="of-world" style={{ width: layout.width, height: layout.height, transform: `translate(${pan.view.x}px, ${pan.view.y}px) scale(${pan.view.scale})` }}>
        <div style={{ position: "absolute", left: shift.x, top: shift.y }}>
          <Track
            layout={drawn}
            state={run?.edges}
            selected={chosen}
            hovered={hovered}
            problems={problems}
            onHover={setHovered}
            onSelect={(id) => select({ kind: "edge", id })}
            wire={gestures.wire && wireFrom ? {
              from: direction === "lr" ? { x: wireFrom.x + wireFrom.width - shift.x, y: wireFrom.y + wireFrom.height / 2 - shift.y } : { x: wireFrom.x + wireFrom.width / 2 - shift.x, y: wireFrom.y + wireFrom.height - shift.y },
              to: { x: gestures.wire.x - shift.x, y: gestures.wire.y - shift.y },
            } : undefined}
          />
          {labels.map((label) => (
            <button key={label.id} type="button" tabIndex={edit ? 0 : -1} className={`of-label${label.vertical ? " vertical" : ""}${run?.edges[label.id]?.status === "taken" ? " lit" : ""}${problems?.[label.id] ? " problem" : ""}`} style={{ left: label.x, top: label.y }} title={edgeTitle(edges.get(label.id)!)} aria-label={`Track ${edgeTitle(edges.get(label.id)!)}`} onClick={() => select({ kind: "edge", id: label.id })} onPointerEnter={() => setHovered(label.id)}>
              {words(label.id)}
            </button>
          ))}
          {full.map((route) => {
            const edge = edges.get(route.id)!
            const spot = labelSpot(route, direction)
            return (
              <div key={route.id} className="of-label full" style={{ left: spot.x, top: spot.y }} title={problems?.[route.id]?.map((p) => p.message).join("\n")}>
                <span>{detailOf(route.id)}</span>
                {edit ? (
                  <button type="button" data-controls="" aria-label={`Insert a step between ${edge.from} and ${edge.to}`} title="Insert a step here" onClick={(e) => edit.onInsert(route.id, e.currentTarget)}>+</button>
                ) : null}
              </div>
            )
          })}
          {edit ? drawn.routes.filter((r) => !full.includes(r) && !labels.some((l) => l.id === r.id) && !r.loop).map((route) => (
            <button key={route.id} type="button" className="of-insert" data-controls="" style={{ left: route.label.x, top: route.label.y }} aria-label={`Insert a step between ${edges.get(route.id)!.from} and ${edges.get(route.id)!.to}`} title="Insert a step here" onClick={(e) => edit.onInsert(route.id, e.currentTarget)}>
              <svg width="10" height="10" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" /></svg>
            </button>
          )) : null}
        </div>
        {boxOrder.map((box) => {
          const node = byId.get(box.id)!
          return (
            <Stop
              key={box.id}
              node={node}
              state={run?.nodes[box.id]}
              mark={marks?.[box.id]}
              lit={Boolean(run)}
              box={box}
              selected={selected?.kind === "node" && selected.id === box.id}
              target={gestures.wire?.over === box.id}
              problems={problems?.[box.id]}
              editable={Boolean(edit)}
              onSelect={() => select({ kind: "node", id: box.id })}
              onFocus={() => pan.reveal(box)}
              onGrab={edit && direction === "lr" ? (e) => gestures.startMove(box.id, e) : undefined}
              onWire={edit ? (e) => { e.stopPropagation(); gestures.startWire(box.id, e) } : undefined}
              onAdd={edit ? (anchor) => { if (!gestures.dragged.current) edit.onAddAfter(box.id, anchor) } : undefined}
            />
          )
        })}
      </div>
      <StageTools pan={pan} boxes={layout.boxes} what="steps" inset={inset} />
    </div>
  )
}
