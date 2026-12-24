import type { NodeStatus, RunState, RunStatus } from "../../../../src/flow/types.ts"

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

/** A paused run holds a step whose attempt has ended: that step is paused, not at work. */
export function asDrawn(run: RunState): RunState {
  if (run.status !== "paused") return run
  const held = Object.values(run.nodes).filter((n) => (n.status === "running" || n.status === "retrying") && !n.items && !n.children.length && !n.attempts.some((a) => a.status === "running"))
  if (!held.length) return run
  return { ...run, nodes: { ...run.nodes, ...Object.fromEntries(held.map((n) => [n.id, { ...n, status: "paused" as NodeStatus }])) } }
}

export const canRetryFrom = (status: RunStatus): boolean => status === "failed" || status === "cancelled" || status === "succeeded"
