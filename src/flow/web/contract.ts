// The HTTP contract between `openflow web` and apps/openflow. Types only.
// Every /api/flow/* request carries `Authorization: Bearer <token>`; the page reads the token from the URL fragment (#t=...).
import type { FlowEvent, Gesture, HumanRequest, Json, LoadedFlow, NodeStatus, NodeType, Problem, RunState, RunStatus, Usage } from "../types.ts"

/** GET /api/flow/info */
export type InfoPayload = { project: string; root: string; version: string; write: boolean; host: { running: boolean; pid?: number } }

export type RunSummary = { id: string; flow: string; title?: string; status: RunStatus; trigger: RunState["trigger"]; parent?: RunState["parent"]; created_at: string; started_at?: string; ended_at?: string; usage: Usage; nodes: Partial<Record<NodeStatus, number>>; active: string[]; error?: RunState["error"] }
export type FlowSummary = { name: string; title?: string; description?: string; nodes: number; valid: boolean; problems: Problem[]; triggers: number; runs: { total: number; active: number; waiting: number }; last?: RunSummary }

/** GET /api/flow/flows */
export type FlowsPayload = { flows: FlowSummary[] }
/** GET /api/flow/flows/:name */
export type FlowPayload = { flow: LoadedFlow; source: string; runs: RunSummary[] }
/** PUT /api/flow/flows/:name. 409 `flow_changed` when base_hash is stale; omit base_hash to create. */
export type SaveFlowBody = { source: string; base_hash?: string }
/** POST /api/flow/validate */
export type ValidateBody = { name: string; source: string }
export type ValidatePayload = { flow: LoadedFlow }

/** GET /api/flow/runs?flow=&status=&limit= (newest first) */
export type RunsPayload = { runs: RunSummary[] }
/** GET /api/flow/runs/:id */
export type RunPayload = { run: RunState }
/** GET /api/flow/runs/:id/events?after=<seq> */
export type EventsPayload = { events: FlowEvent[] }
/** GET /api/flow/runs/:id/log?node=&visit=&index=&offset= : bytes from offset, at most 256 KB. */
export type LogPayload = { text: string; next: number; size: number }

/** GET /api/flow/needs : human nodes and interrupted nodes, oldest first. */
export type NeedItem = { run: string; flow: string; title?: string; node: string; node_title?: string; index?: number; request: HumanRequest }
export type NeedsPayload = { needs: NeedItem[] }

/** GET /api/flow/providers */
export type ProvidersPayload = { providers: { name: string; type: string; model?: string; default: boolean; problems: string[] }[]; skills: string[] }

export type StatsUsage = { cost_usd: number; input_tokens: number; output_tokens: number }
/** Rates are 0 to 1, and null when there is nothing to divide by; so are the percentiles. */
export type StatsRow = StatsUsage & {
  runs: number; succeeded: number; failed: number; cancelled: number; active: number
  success_rate: number | null; median_ms: number | null; p90_ms: number | null; waiting_ms: number
  loop_rounds: number; reviewed_runs: number; first_pass_rate: number | null
}
export type StatsNode = StatsUsage & { flow: string; node: string; type: NodeType; runs: number; visits: number; attempts: number; failed_attempts: number; median_ms: number | null; p90_ms: number | null; waiting_ms: number }
export type StatsModel = StatsUsage & { model: string; attempts: number; failed_attempts: number; median_ms: number | null; p90_ms: number | null }
/** GET /api/flow/stats?days=&flow= */
export type StatsPayload = { days: number; since: string; total: StatsRow; flows: (StatsRow & { flow: string })[]; nodes: StatsNode[]; models: StatsModel[] }

/** POST /api/flow/gesture (write mode). `run` is set for `start`. `queued` means no host is running yet. */
export type GestureBody = { gesture: Gesture; click_id?: string }
export type GesturePayload = { ok: true; queued: boolean; run?: string; data?: Json }

/** Any failure. */
export type ErrorPayload = { error: string; message: string; next?: string; problems?: Problem[] }

/** GET /api/flow/stream : server-sent events, event name = type. The client refetches what changed. */
export type StreamEvent = { type: "hello" } | { type: "run"; id: string; seq: number; status: RunStatus } | { type: "flows" } | { type: "host"; running: boolean }
