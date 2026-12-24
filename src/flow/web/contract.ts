// The HTTP contract between `openflow web` and apps/openflow. Types only.
// Every /api/flow/* request carries `Authorization: Bearer <token>`; the page reads the token from the URL fragment (#t=...).
import type { EdgeStatus, FieldSpec, FlowEvent, FlowNode, FlowRecord, KindDef, LoadedKind, Gesture, HumanRequest, Json, LoadedFlow, NodeStatus, NodeType, Problem, RunState, RecordStatus, RecordView, RunStatus, ScreenType, Usage } from "../types.ts"

/** GET /api/flow/info */
export type InfoPayload = { project: string; root: string; version: string; write: boolean; host: { running: boolean; pid?: number } }

export type RunSummary = { id: string; flow: string; title?: string; status: RunStatus; trigger: RunState["trigger"]; parent?: RunState["parent"]; created_at: string; started_at?: string; first_started_at?: string; ended_at?: string; usage: Usage; nodes: Partial<Record<NodeStatus, number>>; active: string[]; error?: RunState["error"]
  /** `usage` of the run and of every subflow run it started. Do not add it up over a run and its children. */
  usage_total: Usage
  /** From the definition the run pinned. `def_hash` is equal for runs of the same pinned definition. */
  flow_title?: string; def_hash: string
  steps: Record<string, NodeStatus>; track: Record<string, EdgeStatus> }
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
export type RunPayload = { run: RunState; usage_total: Usage }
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

/** GET /api/flow/kinds. A kind with problems has no `def`. */
export type KindsPayload = { kinds: LoadedKind[] }
export type RecordProblemItem = Problem & { file: string; kind: string; id?: string }
/** GET /api/flow/records?kind=&where=&q=&sort=&limit= : without bodies; `total` counts what matches. */
export type RecordsPayload = { records: (Omit<FlowRecord, "body"> & { broken?: boolean })[]; total: number; problems: RecordProblemItem[] }
export type RecordRun = { id: string; flow: string; title?: string; status: RunStatus; created_at: string }
/** GET /api/flow/records/:id : `links` are the records that point at it, `runs` the runs that wrote it. */
export type RecordPayload = {
  record: FlowRecord & { broken?: boolean }
  kind: KindDef
  links: { id: string; kind: string; title: string; status: string; field: string }[]
  runs: RecordRun[]
  problems: RecordProblemItem[]
}

/** A column of a board. Moving a card there is the `record` gesture setting `group_by` to `value`, with the row's `hash` as `base`. */
export type RecordGroup = { id: string; title: string; value: Json; done?: boolean; count: number }
/** `values` has the screen's columns. `group` on a board, `date` on a calendar, `parent` in a tree. */
export type RecordRow = { id: string; title: string; status: string; updated_at: string; updated_by: string; hash: string; values: Record<string, Json>; broken?: boolean; group?: string; date?: string; parent?: string }

/** POST /api/flow/gesture (write mode). `run` is set for `start`. `queued` means no host is running yet. */
export type GestureBody = { gesture: Gesture; click_id?: string }
export type GesturePayload = { ok: true; queued: boolean; run?: string; data?: Json }

// ---- domains and screens. Titles, statuses, ids, times and counts only: no prompts, outputs or logs. -------

export type ScreenRef = { id: string; title: string; type: ScreenType }
export type RunCounts = { total: number; active: number; waiting: number }
export type DomainSummary = { name: string; title?: string; description?: string; color?: string; flows: string[]; screens: ScreenRef[]; valid: boolean; problems: Problem[]; runs: RunCounts }
/** GET /api/flow/domains */
export type DomainsPayload = { domains: DomainSummary[] }
/** GET /api/flow/domains/:name */
export type DomainPayload = { domain: DomainSummary; flows: { name: string; title?: string; valid: boolean; screens: ScreenRef[]; runs: RunCounts }[] }

export type ScreenCard = {
  run: string
  flow: string
  title?: string
  status: RunStatus
  trigger: RunState["trigger"]
  /** The nodes at work, in child runs where the node is a subflow. At most 10; `active_count` has them all. */
  active: { run: string; node: string; title: string; status: NodeStatus }[]
  active_count: number
  /** A person has to act: a decision, an interrupted node or a run paused over its budget. */
  waiting: boolean
  created_at: string
  /** The first start, also after a retry. */
  started_at?: string
  ended_at?: string
  /** Up to now for a run that has not ended. */
  duration_ms?: number
  /** Subflows included. */
  cost_usd?: number
  error?: string
}
export type ScreenNeed = {
  kind: "human" | "interrupted" | "paused"
  run: string
  flow: string
  title?: string
  node?: string
  node_title?: string
  index?: number
  since: string
  options?: { id: string; label: string; recommended?: boolean }[]
  /** Why a run is paused. */
  note?: string
}
export type FlowGraphNode = { id: string; type: FlowNode["type"]; title?: string; flow?: string; ui?: { x: number; y: number }; runs: { active: number; waiting: number; failed: number } }
export type FlowGraphEdge = { id: string; from: string; to: string; on: string; when?: string; label?: string; loop?: number }
/** `external`: called or triggered by a flow of the screen without belonging to it. */
export type DomainGraphNode = { id: string; title?: string; valid: boolean; external: boolean; runs: RunCounts & { succeeded: number; failed: number } }
export type DomainGraphEdge = { from: string; to: string; kind: "call" | "trigger"; on?: string; count: number }
export type ConnectorState = "ok" | "missing" | "problem"
export type ConnectorKind = "provider" | "command" | "skill" | "script" | "prompt" | "subflow" | "trigger" | "notify"
export type ConnectorItem = { kind: ConnectorKind; name: string; state: ConnectorState; note?: string; models?: string[]; nodes: string[] }
export type TableCell = string | number | boolean | null
export type MetricFigures = { total: number; succeeded: number; failed: number; cancelled: number; success_rate: number | null; median_duration_ms: number | null; cost_usd: number }

export type ScreenBase = { owner: { kind: "flow" | "domain"; name: string }; id: string; title: string; at: string; flows: { name: string; title?: string }[]; problems: { path: string; message: string; run?: string }[] }
/** GET /api/flow/screens/<flow|domain>/:owner/:id */
export type ScreenPayload = ScreenBase & (
  | { type: "board"; columns: { id: string; title: string; count: number; cards: ScreenCard[] }[] }
  | { type: "graph"; level: "flow"; flow: string; nodes: FlowGraphNode[]; edges: FlowGraphEdge[] }
  | { type: "graph"; level: "domain"; nodes: DomainGraphNode[]; edges: DomainGraphEdge[] }
  | { type: "timeline"; days: number; from: string; to: string; total: number; bars: ScreenCard[] }
  | { type: "table"; columns: string[]; total: number; rows: { run: string; flow: string; title?: string; status: RunStatus; cells: TableCell[] }[] }
  | { type: "needs"; needs: ScreenNeed[] }
  | { type: "records"; view: RecordView; kind: { name: string; title: string; statuses: RecordStatus[]; fields: Record<string, FieldSpec> }; group_by?: string; date_field?: string
      columns: { id: string; title: string }[]; groups?: RecordGroup[]; total: number; rows: RecordRow[] }
  | { type: "connectors"; items: { flow: string; title?: string; state: ConnectorState; note?: string; items: ConnectorItem[] }[] }
  | ({ type: "metrics"; days: number; per_day: { day: string; total: number; succeeded: number; failed: number; cost_usd: number }[]; by_flow: ({ flow: string } & MetricFigures)[] } & MetricFigures)
)

/** Any failure. */
export type ErrorPayload = { error: string; message: string; next?: string; problems?: Problem[] }

/** GET /api/flow/stream : server-sent events, event name = type. The client refetches what changed. */
export type StreamEvent = { type: "hello" } | { type: "run"; id: string; seq: number; status: RunStatus } | { type: "flows" } | { type: "host"; running: boolean }
