// The zoom buttons of a stage. While stops are out of sight, the last one says so and shows them all.
import { outOfSight, type Inset } from "../model/view.ts"
import { Button } from "../ui/button"
import type { usePanZoom } from "./use-pan-zoom.ts"

type Box = { x: number; y: number; width: number; height: number }

export function StageTools({ pan, boxes, what, inset = {} }: { pan: ReturnType<typeof usePanZoom>; boxes: Box[]; /** The stops, in the plural: steps, flows. */ what: string; inset?: Inset }) {
  const hidden = outOfSight(boxes, pan.view, pan.frame, inset)
  return (
    <div className="of-stage-tools" data-controls="" style={{ right: 12 + (inset.right ?? 0), bottom: 12 + (inset.bottom ?? 0) }}>
      <Button kind="quiet" small label="Zoom out" onPress={() => pan.zoom(1 / 1.25)}>−</Button>
      <Button kind="quiet" small label="Zoom in" onPress={() => pan.zoom(1.25)}>+</Button>
      <Button kind="quiet" small label={hidden ? undefined : "Fit the graph"} title={hidden ? `${hidden} of ${boxes.length} ${what} are out of sight` : undefined} onPress={pan.fitAll}>{hidden ? `Show all ${boxes.length} ${what}` : "Fit"}</Button>
    </div>
  )
}
