import type { FlowNode, NodeState, NodeStatus, RunState, RunStatus } from "../../../../src/flow/types.ts"
import { waitOf } from "../screens/model/waits.ts"

export type Tone = "accent" | "ok" | "warn" | "danger" | "info" | "neutral"
export type StatusLook = { label: string; mark: string; tone: Tone }

const LOOK: Record<RunStatus | NodeStatus, StatusLook> = {
  queued: { label: "Queued", mark: "○", tone: "neutral" },
  pending: { label: "Not started", mark: "○", tone: "neutral" },
  running: { label: "Running", mark: "▶", tone: "info" },
  waiting: { label: "Waiting", mark: "?", tone: "warn" },
  retrying: { label: "Retrying", mark: "↻", tone: "warn" },
  interrupted: { label: "Interrupted", mark: "!", tone: "warn" },
  paused: { label: "Paused", mark: "‖", tone: "warn" },
  succeeded: { label: "Succeeded", mark: "✓", tone: "ok" },
  failed: { label: "Failed", mark: "✕", tone: "danger" },
  skipped: { label: "Skipped", mark: "–", tone: "neutral" },
  cancelled: { label: "Cancelled", mark: "⊘", tone: "neutral" },
}

export const RUN_STATUSES: RunStatus[] = ["queued", "running", "waiting", "paused", "succeeded", "failed", "cancelled"]

export function statusLook(status: string): StatusLook {
  return Object.hasOwn(LOOK, status) ? LOOK[status as RunStatus] : { label: status, mark: "•", tone: "neutral" }
}

export const isLive = (status: RunStatus): boolean => status === "queued" || status === "running" || status === "waiting" || status === "paused"

export type RunAction = "cancel" | "pause" | "resume" | "retry"

/** Which run gestures make sense for a status. */
export function runActions(status: RunStatus): RunAction[] {
  if (status === "queued" || status === "running" || status === "waiting") return ["pause", "cancel"]
  if (status === "paused") return ["resume", "cancel"]
  if (status === "failed" || status === "cancelled") return ["retry"]
  return []
}

const asksModel = (node: FlowNode) => node.type === "agent" || node.type === "chat"

/** The step was started and none of its work has begun: other steps are at work, or the daily cap has no room beside them. */
export function waitsToStart(node: FlowNode, state: NodeState): boolean {
  if (state.status !== "running") return false
  // Some items may be at work while the next one waits.
  if (waitOf(state)) return !state.attempts.some((a) => a.status === "running" && (!state.started_at || a.started_at >= state.started_at))
  if (!(asksModel(node) || node.type === "script")) return false
  return !state.attempts.some((a) => !state.started_at || a.started_at >= state.started_at)
}

/**
 * Two states of the engine that a person would misread. A step that a paused run holds is `waiting`, and no person is
 * asked about it: drawn as paused. A step whose work has not begun is `running`: drawn as queued.
 */
export function asDrawn(run: RunState): RunState {
  const drawn = (n: NodeState) => {
    if (n.held?.why === "paused") return "paused"
    const node = n.status === "running" ? run.def.nodes.find((d) => d.id === n.id) : undefined
    return node && waitsToStart(node, n) ? "queued" : undefined
  }
  const other = Object.values(run.nodes).flatMap((n) => { const status = drawn(n); return status ? [[n.id, { ...n, status: status as NodeStatus }] as const] : [] })
  return other.length ? { ...run, nodes: { ...run.nodes, ...Object.fromEntries(other) } } : run
}

export const canRetryFrom = (status: RunStatus): boolean => status === "failed" || status === "cancelled" || status === "succeeded"
