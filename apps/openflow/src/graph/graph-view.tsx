import { useMemo } from "react"
import { View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import type { EdgeStatus, FlowEdge, FlowNode, NodeState } from "../../../../src/flow/types.ts"
import { layoutGraph } from "../model/layout.ts"
import { Edges } from "./edges"
import { NodeCard } from "./node-card"
import { usePanZoom } from "./use-pan-zoom.ts"

export function GraphView({ nodes, edges, states, edgeStates, selected, onSelect }: {
  nodes: FlowNode[]
  edges: FlowEdge[]
  states?: Record<string, NodeState>
  edgeStates?: Record<string, { status: EdgeStatus; loops: number }>
  selected?: string
  onSelect: (id: string) => void
}) {
  const { theme } = useTheme()
  const { isPhone } = useViewport()
  const direction = isPhone ? "tb" : "lr"
  const layout = useMemo(() => layoutGraph(nodes, edges, direction), [nodes, edges, direction])
  const pan = usePanZoom(layout, isPhone ? 0.75 : 0.55, layout.boxes.find((b) => b.id === selected))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  // Reading order for the keyboard: along the flow, then across it.
  const boxes = [...layout.boxes].sort((a, b) => a.rank - b.rank || (direction === "lr" ? a.y - b.y : a.x - b.x))
  return (
    <View
      ref={pan.ref as never}
      role="group"
      aria-label="Flow graph. Drag or use the arrow keys to move, plus and minus to zoom, 0 to fit."
      tabIndex={0}
      testID="graph"
      style={{ flex: 1, minHeight: 0, overflow: "hidden", backgroundColor: theme.colors.bg, ...({ touchAction: "none", userSelect: "none", cursor: "grab", backgroundImage: `radial-gradient(${theme.colors.border} 1px, transparent 1px)`, backgroundSize: `${20 * pan.view.scale}px ${20 * pan.view.scale}px`, backgroundPosition: `${pan.view.x}px ${pan.view.y}px` } as object) }}
    >
      <View style={{ position: "absolute", left: 0, top: 0, width: layout.width, height: layout.height, transformOrigin: "0 0", transform: [{ translateX: pan.view.x }, { translateY: pan.view.y }, { scale: pan.view.scale }] }}>
        <Edges layout={layout} edges={edges} states={edgeStates} />
        {boxes.map((box) => (
          <NodeCard key={box.id} node={byId.get(box.id)!} state={states?.[box.id]} box={box} selected={selected === box.id} onSelect={() => onSelect(box.id)} onFocus={() => pan.reveal(box)} />
        ))}
      </View>
      <View {...({ dataSet: { controls: "" } } as object)} style={{ position: "absolute", right: 12, bottom: 12, flexDirection: "row", gap: 2, padding: 2, borderRadius: theme.radius.control + 2, backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border }}>
        <Button variant="ghost" size="sm" accessibilityLabel="Zoom out" onPress={() => pan.zoom(1 / 1.25)}>−</Button>
        <Button variant="ghost" size="sm" accessibilityLabel="Zoom in" onPress={() => pan.zoom(1.25)}>+</Button>
        <Button variant="ghost" size="sm" accessibilityLabel="Fit the graph" onPress={pan.fit}>Fit</Button>
      </View>
    </View>
  )
}
