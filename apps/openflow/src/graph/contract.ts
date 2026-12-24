// What the stage (graph-view.tsx) offers to the run page, the replay and the editor.
import type { FlowDef, Problem, RunState } from "../../../../src/flow/types.ts"

export type Selection = { kind: "node"; id: string } | { kind: "edge"; id: string } | null

export type StageEdit = {
  /** `+` on a stop: add a step after it. `anchor` is the button pressed, to open the choice next to it. */
  onAddAfter: (node: string, anchor?: HTMLElement) => void
  /** `+` on track: insert a step between its two stops. */
  onInsert: (edge: string, anchor?: HTMLElement) => void
  onConnect: (from: string, to: string) => void
  /** Called once, when the drag ends. */
  onMove: (node: string, x: number, y: number) => void
  onDelete: (selection: NonNullable<Selection>) => void
}

export type StageProps = {
  def: FlowDef
  /** Live or replayed state. Without it the graph is drawn unlit. */
  run?: Pick<RunState, "nodes" | "edges" | "status">
  /** What to say on a stop when there is no one run to light: counts of the runs that are there. */
  marks?: Record<string, { status: "waiting" | "running" | "failed"; text: string }>
  selected: Selection
  onSelect: (selection: Selection) => void
  edit?: StageEdit
  /** Problems by node id, or by edge id. */
  problems?: Record<string, Problem[]>
  /** Space the inspector or replay bar covers, so Fit keeps clear of it. */
  inset?: { right?: number; bottom?: number }
}
