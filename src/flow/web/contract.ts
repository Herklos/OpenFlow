// The HTTP contract between `openflow web` and apps/openflow. Types only.
// Every /api/flow/* request carries `Authorization: Bearer <token>`; the page reads the token from the URL fragment (#t=...).
import type { KnowledgeSource, NotifyOn } from "../types.ts"
import type { DashboardBlock, EdgeStatus, FieldSpec, FlowEvent, FlowNode, FlowRecord, Gesture, HumanRequest, InputSpec, Json, KindDef, LoadedFlow, LoadedKind, Look, NodeError, NodeStatus, NodeType, OnOver, Period, Person, Problem, RecordStatus, RecordView, Repeat, RunState, RunStatus, ScreenType, Usage } from "../types.ts"
import type { EvalCheck, EvalGesture, EvalProgress, EvalResult, EvalSummary } from "../evals/types.ts"
import type { Answered, Rule } from "../rules/types.ts"
export type { AboutPayload, Due, ForgetPlanPayload, PrivacyPayload } from "../privacy/types.ts"

/** GET /api/flow/info */
export type InfoPayload = { project: string; root: string; version: string; write: boolean; host: { running: boolean; pid?: number }
  /** Set when the config names `people`. `id` is null for whoever runs OpenFlow without being one of them. */
  me?: { id: string | null; manage: boolean }; people?: Record<string, Person> }

export type RunSummary = { id: string; flow: string; title?: string; status: RunStatus; trigger: RunState["trigger"]; parent?: RunState["parent"]; created_at: string; started_at?: string; first_started_at?: string; ended_at?: string; usage: Usage; nodes: Partial<Record<NodeStatus, number>>; active: string[]; error?: RunState["error"]
  /** `usage` of the run and of every subflow run it started. Do not add it up over a run and its children. */
  usage_total: Usage
  /** The run whose end or whose writing started this one. */
  after?: string
  /** Set when triggers started runs after this one, or after a run it called: how many, counting those that came after them, and what this run and all of those have used. */
  chain?: RunChain
  /** From the definition the run pinned. `def_hash` is equal for runs of the same pinned definition. */
  flow_title?: string; def_hash: string
  steps: Record<string, NodeStatus>; track: Record<string, EdgeStatus>
  /** `one_at_a_time`: queued until this run ends. */
  waits_for?: string
  /** Steps a pause holds: their status is `waiting`. */
  held?: string[] }
export type RunChain = { runs: number; usage: Usage }
/** What the runs of the last 30 days that succeeded cost, subflows included: `high_usd` is the 90th percentile. */
export type FlowCost = { runs: number; median_usd: number; high_usd: number }
/** How long those runs took, without the time a question to a person was open: `high_ms` is the 90th percentile. */
export type FlowDuration = { runs: number; median_ms: number; high_ms: number }
export type FlowSummary = { name: string; title?: string; description?: string; nodes: number; valid: boolean; problems: Problem[]; triggers: number; runs: { total: number; active: number; waiting: number }; last?: RunSummary; /** Left out under 3 such runs, or when none cost anything. */ cost?: FlowCost; /** Left out under 3 such runs. */ duration?: FlowDuration }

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
export type RunPayload = { run: RunState; usage_total: Usage
  /** `next`: those that came straight after this run or a run it called, the newest first and 50 at most of `count`; `usage` and `runs` of each are with what came after it. */
  chain?: RunChain & { count: number; next: (RunChain & Pick<RunSummary, "id" | "flow" | "title" | "flow_title" | "status">)[] } }
/** GET /api/flow/runs/:id/events?after=<seq> */
export type EventsPayload = { events: FlowEvent[] }
/** GET /api/flow/runs/:id/log?node=&visit=&index=&offset= : bytes from offset, at most 256 KB. */
export type LogPayload = { text: string; next: number; size: number; /** When something was last written to it. */ at?: string }

/**
 * `chat` nodes. `run.nodes[id].chat` (one `ChatState`, or one per item) has the messages, `replying` while the agent is at
 * work, `draft` while the written output waits for confirmation and `error` after a failed turn. A need with `request.chat`
 * is the person's turn (`done` marks a finished conversation): answer with the gesture `say {run, node, index?, text}` or end it with `decide`.
 */
export type { ChatMessage, ChatState, ChatTurn } from "../types.ts"

/** GET /api/flow/evals */
export type EvalsPayload = { evals: { name: string; flow?: string; node?: string; cases?: number; results: number; problems: Problem[]; last?: { at: string; stopped?: string } & EvalSummary }[] }
/** GET /api/flow/evals/:name : the newest results first, at most 20. */
export type EvalPayload = {
  name: string; problems: Problem[]; flow?: string; node?: string; models?: string[]; prompts?: string[]; repeat?: number
  cases?: { name: string; inputs: Record<string, Json>; checks: EvalCheck[]; expected?: Json; hash: string }[]
  results: { result: EvalResult; summary: EvalSummary }[]
  /** Of the last start, from the page or the terminal. */
  progress?: EvalProgress
}
/**
 * GET /api/flow/evals/:name/plan?models=a,b&prompts=x.md&repeat=n : what a start would do; no model is called. To start, send the gesture
 * `{type: "eval", name, models?, prompts?, repeat?, max_cost_usd, allow_unpriced?, plan: hash}` with the same choices (write mode, a host running);
 * `{type: "eval_stop", name}` stops it between calls. Refusals: 409 `plan_changed`, `unpriced_calls`, `eval_running`, `day_cap`, `no_host`, `stale`, `not_running`; 422 `invalid_eval`.
 */
export type EvalPlanPayload = {
  name: string; flow: string; node?: string; models: string[]; prompts: string[]; repeat: number; case_runs: number
  /** `cost_usd` estimates the priced calls only. No `model`: the provider's own default. */
  calls: { adapter: string; model?: string; calls: number; cost_usd: number; unpriced_calls: number }[]
  total: { cases: number; calls: number; cost_usd: number; unpriced_calls: number }
  notes: string[]
  hash: string
}
/** GET /api/flow/rules?days= : the rules with today's count, their problems, and what they answered (oldest first). */
export type RulesPayload = { base: string; rules: (Rule & { today: number })[]; problems: Problem[]; answers: Answered[] }
/**
 * POST /api/flow/rules (write mode): `rules` is the whole list in order; one with `at` (as GET gave it) keeps its
 * place in the file and its comments, one without is new, one left out is removed. Answers with the new RulesPayload;
 * 409 `rules_changed` when `base` is stale, 422 `needs_allow_writes` for a new or changed rule that reaches outside.
 */
export type SaveRulesBody = { base: string; rules: { at?: number; name?: string; flow: string; node: string; when?: string; choose: string; max_per_day?: number; allow_writes?: boolean }[] }
export type { EvalGesture, EvalProgress, Rule }
export type { Added, CaseDraftPayload, EvalAttempt, EvalCell, EvalCheck, EvalResult, EvalSummary } from "../evals/types.ts"

/**
 * GET /api/flow/needs : human nodes and interrupted nodes, oldest first. A question with `show` has
 * `request.shown`, each with `changed` when the file is no longer the one that was asked about.
 * GET /api/flow/runs/:run/shown/:node/:n?index= : the bytes of `shown[n]` of the question that waits, else of the
 * last one. Inline for png, jpeg, gif, webp, pdf and plain text, anything else as a download; `X-Changed: 1` when
 * the bytes changed; 404 `unknown_file`, 413 over 25 MB. Read it with the token and show it from a blob.
 */
export type NeedItem = { run: string; flow: string; title?: string; node: string; node_title?: string; index?: number; request: HumanRequest }
/** A provider no run uses until a person lifts it, and the runs that need it wait. */
export type SuspendedProvider = { provider: string; since: string; code: string; message: string }
/** A poll trigger that has failed three times or more. */
export type NeedsPayload = { needs: NeedItem[]; suspended: SuspendedProvider[]; polls?: PollProblem[]; refused?: RefusedStart[]; damaged?: DamagedRun[]; lost?: LostState[]; /** Of the last day. */ restart?: Restart }
/**
 * A start that did not happen though a trigger asked for it: its chain went on too long (`after` is the run that would
 * have caused it), or the flow did not take what the trigger gave (`trigger` is its type).
 */
export type RefusedStart = { flow: string; inputs: Record<string, Json>; why: string; at: string; after?: string; trigger?: string; record?: string }
/** A run whose journal does not hold together: it is not carried on. `openflow repair <run>` cuts it at the last good event. */
export type DamagedRun = { run: string; flow?: string; why: string }
/** A file of .flows/state/ that could not be read: it was set aside and started anew. */
export type LostState = { file: string; at: string; means: string }
/** The last time nothing ran. `cut`: OpenFlow or the computer went down; `stopped`: a person did it; `slept`: the computer did. */
export type Restart = { from: string; to: string; how: "cut" | "stopped" | "slept"; cut: { run: string; flow: string; node: string; index?: number; /** A person has to say whether it is made again. */ asks: boolean }[]; missed: { flow: string; times: number }[] }
export type PollProblem = { flow: string; connection: string; failures: number; since: string; message: string }

/** GET /api/flow/providers. `offered` is what opencode has; empty when it cannot be asked. `next` says how to sign in. */
export type ProvidersPayload = {
  providers: { name: string; type: string; model?: string; default: boolean; problems: string[] }[]
  skills: string[]
  /** Names of the knowledge sources in the config. */
  knowledge?: string[]
  /** Names of the other repositories in the config. */
  repositories?: string[]
  /** Providers not used until a person lifts them with `openflow providers resume`. */
  suspended?: SuspendedProvider[]
  catalog?: { at: string; source: "server" | "cli" }
  offered: { id: string; name: string; signed_in: boolean; how?: string; next?: string; /** Flows whose agents call it. */ flows: string[]; models: { ref: string; context?: number; price?: { input: number; output: number } }[] }[]
}

/** GET /api/flow/limits. `level` is `all`, `provider`, `domain` or `flow`; `left` is null without a cap; `unknown` counts attempts whose cost is not in `spent`. */
export type LimitRow = { level: "all" | "provider" | "domain" | "flow"; name: string; title?: string; day_cost_usd: number | null; spent: number; left: number | null; unknown: number; base: string; /** What it will have spent by midnight, at a guess; left out when nothing says. */ forecast_usd?: number }
/** `resets_at` is when the day ends; `uncovered` are the paid providers that flows use with no cap at any level. */
export type LimitsPayload = { since: string; resets_at: string; unpriced: "ask" | "allow"; /** For the project; the budget of a flow may say otherwise. */ on_over: OnOver; /** Part of a cap that is spent when `limit_near` goes out; 0 is never. */ warn_at: number; /** The most a run and all that it sets off may cost; null is no limit. */ chain_cost_usd: number | null; uncovered: string[]; rows: LimitRow[] }
/** PUT /api/flow/limits (write mode): null removes the cap. `{on_over, base}`, with the `base` of the row `all`, sets `on_over` instead, `{warn_at, base}` when the warning goes out, and `{chain_cost_usd, base}` the limit of a run with all that it sets off. Answers with the new LimitsPayload; 409 `limits_changed` when `base` is stale. */
export type SaveLimitBody = { level: "all" | "provider" | "domain" | "flow"; name: string; day_cost_usd: number | null; base: string }

/** GET /api/flow/config. `notify` holds the digest entries; one with `command: true` runs a command, which the page neither sees nor changes. */
export type DigestEntry = { on: NotifyOn[]; at: string; url?: string; command?: true }
export type ConfigPayload = { base: string; /** Who may review whom when a flow says nothing. */ independence: "maker" | "model"; quiet: string | null; notify: DigestEntry[]; knowledge: Record<string, KnowledgeSource>; /** The sources kept in a file of their own, .flows/knowledge/<name>.yaml: a save leaves them there. */ knowledge_files: string[]; /** Read only: a command is written in config.yaml by hand. */ converters: Record<string, string[]>; calendar: CalendarSettings | null; /** `timezone:` of the config, else the machine's. */ timezone: string; /** The machine's is used, because the config names none. */ timezone_machine: boolean; problems: Problem[] }
/** `days` are sun to sat, `holidays` days such as 2026-12-25, `hours` such as "09:00-18:00". */
export type CalendarSettings = { days: string[]; holidays: string[]; hours: string | null }
/**
 * GET and POST (write mode, makes or changes the key) /api/flow/domains/:name/calendar. `made` is null while there is no key.
 * `address` is a path of this server; it holds `?key=` only in the answer to POST, the one time the key is known.
 */
export type CalendarAddressPayload = { made: string | null; address: string | null }
/**
 * POST /api/flow/config (write mode): what is left out stays. `notify` replaces the digest entries with a url, `knowledge` all sources,
 * `quiet: null` removes it, `calendar` replaces the working days (`calendar: null` removes them). `converters` is refused. Answers with the new ConfigPayload; 409 `config_changed` when `base` is stale, 422 when it would not load.
 */
export type SaveConfigBody = { base: string; independence?: "maker" | "model"; calendar?: Partial<CalendarSettings> | null; quiet?: string | null; timezone?: string | null; notify?: { on: NotifyOn[]; at: string; url: string }[]; knowledge?: Record<string, KnowledgeSource> }

export type StatsUsage = { cost_usd: number; input_tokens: number; output_tokens: number }
/** Rates are 0 to 1, and null when there is nothing to divide by; so are the percentiles. */
export type StatsRow = StatsUsage & {
  runs: number; succeeded: number; failed: number; cancelled: number; active: number
  success_rate: number | null; median_ms: number | null; p90_ms: number | null; waiting_ms: number
  loop_rounds: number; reviewed_runs: number; first_pass_rate: number | null
}
export type StatsNode = StatsUsage & { flow: string; node: string; type: NodeType; runs: number; visits: number; attempts: number; failed_attempts: number; median_ms: number | null; p90_ms: number | null; waiting_ms: number }
export type StatsModel = StatsUsage & { model: string; attempts: number; failed_attempts: number; median_ms: number | null; p90_ms: number | null }
/** What a row is held against: the same figures of the period of equal length just before. */
export type StatsPeriod = Pick<StatsRow, "runs" | "succeeded" | "success_rate" | "first_pass_rate" | "median_ms" | "waiting_ms" | "cost_usd" | "loop_rounds">
/** A figure with the one that guards it. A cost is per succeeded run; rates are 0 to 1. */
export type StatsPair = { figure: "median_ms" | "cost_per_success_usd" | "runs"; now: number; before: number; guard: "first_pass_rate" | "success_rate"; guard_now: number; guard_before: number; verdict: "better" | "not a gain yet" | "worse" | "same" }
/** `previous` is left out when that period had no runs, `pairs` when nothing can be said. */
export type StatsCompared = StatsRow & { previous?: StatsPeriod; pairs?: StatsPair[] }
/** GET /api/flow/stats?days=&flow= */
export type StatsPayload = { days: number; since: string; total: StatsCompared; flows: (StatsCompared & { flow: string })[]; nodes: StatsNode[]; models: StatsModel[] }

/** GET /api/flow/kinds. A kind with problems has no `def`. With `?counts=1`: how many records, and how many whose status is not `done`. */
export type KindsPayload = { kinds: (LoadedKind & { count?: number; open?: number })[] }
/** GET /api/flow/kinds/:name, for its editor. `used`: how many records hold each status and field, also ones the kind does not name. `mentions`: files of flows and domains that name this kind and have the word in them. */
export type KindPayload = { name: string; source: string; hash: string; problems: Problem[]; used: { total: number; statuses: Record<string, number>; fields: Record<string, number> }; mentions: Record<string, string[]> }
/** POST /api/flow/kinds/:name/validate, body {source}. Warnings say which flows, domains and kinds it would break. */
export type ValidateKindPayload = { problems: Problem[] }
/** PUT /api/flow/kinds/:name. `moves`: what a status or field of the records becomes, as {old: new}. Omit base_hash to create. */
export type SaveKindBody = SaveFlowBody & { moves?: { statuses?: Record<string, string>; fields?: Record<string, string> } }
/** `changed`: how many records followed a rename. */
export type SaveKindPayload = { hash: string; changed: number; problems: Problem[] }
/** GET /api/flow/records/:keep/merge?with=:gone. Send `plan` back in the `merge` gesture {keep, gone, plan}. */
/** GET /api/flow/records/duplicates?kind= gives DuplicatesPayload. */
export type { DuplicatesPayload, LikePayload, MergePlanPayload } from "../records/merge/types.ts"
/** What a link field points at. `missing` when that record is gone. */
export type RecordRef = { id: string; title?: string; status?: string; missing?: boolean }
export type RecordProblemItem = Problem & { file: string; kind: string; id?: string }
/** Why some records are not among those sent: only the newest, the newest of each column, or those of the weeks shown. */
export type Cut = "newest" | "columns" | "month"
/** GET /api/flow/records?kind=&where=&q=&sort=&limit= : without bodies; `total` counts what matches. With neither `sort` nor `limit`, a long list is cut for `view=board`, or for `view=calendar&date=&month=`; `counts` then has every record by status. */
export type RecordsPayload = { records: (Omit<FlowRecord, "body"> & { broken?: boolean })[]; total: number; cut?: Cut; counts?: Record<string, number>; refs: Record<string, RecordRef>; problems: RecordProblemItem[] }
export type RecordRun = { id: string; flow: string; title?: string; status: RunStatus; created_at: string }
/** `by` is `owner`, a run id, or empty when the record is older than its history. `flow` is the flow of that run. */
export type RecordHistoryItem = { at: string; by: string; type: "created" | "changed" | "note"; changes?: Record<string, [Json, Json]>; text?: string; flow?: string; /** The record it was on, before a merge. */ from?: string }
/** GET /api/flow/records/:id : `links` are the records that point at it, `runs` the runs that wrote it. */
/** A flow that takes a record of this kind: starting it with `input` set to the id. */
export type RecordFlow = { name: string; title?: string; description?: string; input: string; cost?: FlowCost; duration?: FlowDuration }
/** GET /api/flow/kinds/:name/flows?ids=A,B : the flows that can start with some of these records, and which `takes`. The host runs `at_once` runs at a time; the others wait. */
export type KindFlowsPayload = { flows: (RecordFlow & { takes: string[] })[]; at_once: number }
export type RecordPayload = {
  record: FlowRecord & { broken?: boolean }
  kind: KindDef
  links: { id: string; kind: string; title: string; status: string; field: string }[]
  /** The targets of its own link fields, by id. */
  refs: Record<string, RecordRef>
  runs: RecordRun[]
  /** Notes and changes, newest first: at most 100 of `history_total`. `refs` also names what they link to. */
  history: RecordHistoryItem[]
  history_total: number
  /** Flows this record can start now: valid, and their `when` holds for it. */
  flows: RecordFlow[]
  problems: RecordProblemItem[]
}

/** A column of a board. Moving a card there is the `record` gesture setting `group_by` to `value`, with the row's `hash` as `base`. */
export type RecordGroup = { id: string; title: string; value: Json; done?: boolean; count: number }
/** `values` has the screen's columns. `group` on a board, `date` on a calendar, `parent` in a tree. */
export type RecordRow = { id: string; title: string; status: string; updated_at: string; updated_by: string; hash: string; values: Record<string, Json>; broken?: boolean; /** A calendar of a kind that repeats: one row for each date of the month asked, with that date here and as `date`. */ occurrence?: string; group?: string; date?: string; /** A calendar with `until`: the last day or moment the record lasts to. */ until?: string; parent?: string }

/** POST /api/flow/gesture (write mode). `run` is set for `start`. `queued` means no host is running yet. */
export type GestureBody = { gesture: Gesture | EvalGesture; click_id?: string }
export type GesturePayload = { ok: true; queued: boolean; run?: string; data?: Json }

// ---- domains and screens. Titles, statuses, ids, times and counts only: no prompts, outputs or logs. -------

export type ScreenRef = { id: string; title: string; type: ScreenType }
export type RunCounts = { total: number; active: number; waiting: number }
export type DomainSummary = { name: string; title?: string; description?: string; color?: string; flows: string[]; screens: ScreenRef[]; valid: boolean; problems: Problem[]; runs: RunCounts }
/** GET /api/flow/domains */
export type DomainsPayload = { domains: DomainSummary[] }
/** GET /api/flow/domains/:name */
export type DomainPayload = { domain: DomainSummary; source: string; hash: string; flows: { name: string; title?: string; valid: boolean; screens: ScreenRef[]; runs: RunCounts }[]; /** The zone of the domain, else of the config, else the machine's. */ timezone: string }

/** PUT /api/flow/domains/:name. Same rules as saving a flow; omit base_hash to create. */
export type SaveDomainBody = SaveFlowBody
/** POST /api/flow/domains/:name/validate, body {source}. `screens` is what the unsaved text would give. */
export type ValidateDomainPayload = { domain: DomainSummary }
/** The reply to PUT /api/flow/domains/:name. `hash` is the next `base_hash`. */
export type SaveDomainPayload = { domain: DomainSummary; hash: string }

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
  /** The values the board asked for with `card`, in its order. */
  values?: TableCell[]
}
export type ScreenNeed = {
  kind: "human" | "interrupted" | "tool" | "paused"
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
/** `record`: `from` writes records of these kinds, and `to` starts from them. */
export type DomainGraphEdge = { from: string; to: string; kind: "call" | "trigger" | "record"; on?: string; records?: string[]; count: number }
export type ConnectorState = "ok" | "missing" | "problem"
export type ConnectorKind = "provider" | "command" | "skill" | "script" | "prompt" | "subflow" | "trigger" | "notify" | "connection"
export type ConnectionState = "ok" | "unchecked" | "missing" | "failed"
export type ConnectionTool = { name: string; title?: string; description?: string; effect: "read" | "write" | "unknown"; arguments: { name: string; type?: string; required: boolean; description?: string }[] }
/** `unchecked` until it was tried with `connections test`. Never a secret's value: only its name and where to set it. */
export type ConnectionItem = {
  name: string; type: "http" | "mcp"; title: string; target: string; state: ConnectionState
  missing: { secret: string; env: string; problem: string }[]; secrets: { name: string; env: string; set: boolean }[]
  /** Why it is not ok. */
  note?: string
  checked_at?: string
  tools?: ConnectionTool[]
}
export type ConnectionRow = ConnectionItem & { used_by: { flow: string; title?: string; nodes: string[] }[] }
/** GET /api/flow/connections. POST /api/flow/connections/:name/test (write mode) tries one and answers with its row. */
export type ConnectionsPayload = { connections: ConnectionRow[] }
export type ConnectorItem = { kind: ConnectorKind; name: string; state: ConnectorState; note?: string; models?: string[]; nodes: string[] }
export type TableCell = string | number | boolean | null
export type ValueHead = Look & { title: string }
export type DocumentRef = { run: string; flow: string; title: string; status: RunStatus; at: string; excerpt: string }
export type CalendarItem = { run: string; flow: string; title?: string; status: RunStatus; waiting: boolean; day: string }
/** What a schedule will start. */
export type CalendarPlan = { flow: string; day: string; at: string }
/** `value` is `null` for an average, smallest or largest of nothing, and a date for those of a date field. */
export type FigureValue = { title: string; value: number | string | null; look: Look; /** One for each unit when the records have several (`unit_from`); `value` is then `null`. */ amounts?: { value: number | string | null; unit?: string }[] }
/** `where` selects the group's records; "Other" and groups of date and time fields have none. */
export type FigureGroup = { id: string; title: string; value: number | null; count: number; where?: string }
export type MetricFigures = { total: number; succeeded: number; failed: number; cancelled: number; success_rate: number | null; median_duration_ms: number | null; cost_usd: number }

export type ScreenBase = { owner: { kind: "flow" | "domain"; name: string }; id: string; title: string; at: string; flows: { name: string; title?: string }[]; problems: { path: string; message: string; run?: string }[] }
/** GET /api/flow/screens/<flow|domain>/:owner/:id */
export type ScreenPayload = ScreenBase & (
  | { type: "board"; card: ValueHead[]; columns: { id: string; title: string; count: number; cards: ScreenCard[] }[] }
  | { type: "graph"; level: "flow"; flow: string; nodes: FlowGraphNode[]; edges: FlowGraphEdge[] }
  | { type: "graph"; level: "domain"; nodes: DomainGraphNode[]; edges: DomainGraphEdge[] }
  | { type: "timeline"; days: number; from: string; to: string; total: number; bars: ScreenCard[] }
  | { type: "table"; columns: ValueHead[]; total: number; rows: { run: string; flow: string; title?: string; status: RunStatus; cells: TableCell[] }[] }
  | { type: "needs"; needs: ScreenNeed[] }
  | { type: "records"; view: RecordView; kind: { name: string; title: string; title_field: string; statuses: RecordStatus[]; fields: Record<string, FieldSpec>; repeat?: Repeat }; group_by?: string; date_field?: string; until_field?: string
      columns: { id: string; title: string }[]; groups?: RecordGroup[]; total: number; cut?: Cut; rows: RecordRow[]; refs: Record<string, RecordRef>
      /** Nothing matches the screen's `where`, and this many records of the kind exist. */
      hidden?: number }
  | { type: "figures"; kind: { name: string; title: string }; total: number; figures: FigureValue[]
      /** `undated`: records without the date. `earlier`: records before the periods shown. */
      by?: { title: string; every?: Period; undated?: number; earlier?: number; /** Records in another unit than the groups show. */ others?: { unit?: string; count: number }[] }; measure?: { title: string; look: Look }; groups?: FigureGroup[]
      /** Nothing matches the screen's `where`, and this many records of the kind exist. */
      hidden?: number }
  | { type: "connectors"; items: { flow: string; title?: string; state: ConnectorState; note?: string; items: ConnectorItem[] }[] }
  | { type: "form"; flow: string; flow_title?: string; description?: string; intro?: string; submit?: string; inputs: Record<string, InputSpec>; recent: ScreenCard[] }
  /** Newest first, at most 100. `open` is the one asked for with `?run=`, else the newest. */
  | { type: "documents"; total: number; documents: DocumentRef[]; open?: DocumentRef & { value: Json; look: Look } }
  /** Days are local, `YYYY-MM-DD`. `month` is `?month=YYYY-MM`, else the current one; items cover the weeks it touches. */
  | { type: "calendar"; month: string; from: string; to: string; items: CalendarItem[]; planned: CalendarPlan[]; undated: number }
  | { type: "dashboard"; blocks: (DashboardBlock & ScreenRef)[] }
  | ({ type: "metrics"; days: number; per_day: { day: string; total: number; succeeded: number; failed: number; cost_usd: number }[]; by_flow: ({ flow: string; pairs?: StatsPair[] } & MetricFigures)[]; pairs?: StatsPair[] } & MetricFigures)
)

/** Any failure. */
export type ErrorPayload = { error: string; message: string; /** The input or field that was refused: `record_not_offered`, `out_of_range`. */ field?: string; next?: string; problems?: Problem[]; /** With 409 `resends_writes`: what a `retry` gesture would send again. It goes through with `resend: true`. */ writes?: { run: string; node: string; index?: number; request: string }[] }

/** `ok` is whether the need is met; `note` says what is set, or how to meet it. */
export type PackNeed = { kind: "model" | "connection" | "secret" | "script"; name: string; ok: boolean; note: string }
/**
 * A built-in pack, or an installed one from a folder or a git address (`builtin: false`: known from
 * .flows/packs.lock alone, so without description, field or needs). `installed` is the installed
 * version; `changed` counts its files that were edited or deleted since.
 */
export type PackPart = { name: string; title: string }
export type PackRow = { name: string; title: string; description: string; field: string; version: string; builtin: boolean; installed: string | null; changed: number; flows: PackPart[]; domains: PackPart[]; kinds: PackPart[]; roles: PackPart[]; needs: PackNeed[] }
/** GET /api/flow/packs */
export type PacksPayload = { packs: PackRow[] }
/**
 * GET /api/flow/packs/:name/plan (built-in only): what adding it, or updating it, would do. `changed` is a file
 * that is there with other content. With `conflicts` the POST is refused. `triggers` start by themselves under
 * `openflow up`; `actions` are the commands and outside calls of its flows. `also` are the packs it needs that are
 * missing and would be added with it: files, conflicts, triggers and actions include theirs.
 */
export type PackPlanPayload = { name: string; version: string; installed: string | null; also: (PackPart & { needs: PackNeed[] })[]; files: { path: string; state: "new" | "same" | "changed" }[]; deletes: string[]; conflicts: { path: string; why: string }[]; triggers: string[]; actions: string[] }
/**
 * POST /api/flow/packs/:name (write mode, body {}): adds the built-in pack, or updates it. 409 `pack_conflicts` with
 * `problems` (one per file) and nothing written. In an update a file the person changed stays, and the new one is
 * written beside it as `<path>.new`.
 */
export type PackInstallPayload = { pack: PackRow; written: string[]; deleted: string[]; kept: { path: string; why: string }[] }

/** GET /api/flow/stream : server-sent events, event name = type. The client refetches what changed. */
export type StreamEvent = { type: "hello" } | { type: "run"; id: string; seq: number; status: RunStatus } | { type: "flows" } | { type: "records" } | { type: "host"; running: boolean }
  | { type: "eval"; name: string; running: boolean; done: number; total: number; spent_usd: number; stopped?: string }

/** A row of an import file and what it does. `row` as a spreadsheet numbers it. */
export type PlanRow = { row: number; action: "create" | "update" | "same" | "refused"; id?: string; title?: string; changes?: { field: string; from: Json; to: Json }[]; message?: string }

/** `POST /api/flow/records/import` with `{kind, text, format, map?, key?, skip_invalid?}` gives the plan; with `confirm: token` it writes (`done`, or `queued` when the host has not answered). */
export type RecordImportPayload = {
  kind: string
  columns: { column: string; field: string | null; sample?: string }[]
  rows: PlanRow[]
  token: string
  done?: { created: string[]; updated: string[]; unchanged: number; refused: PlanRow[] }
  queued?: boolean
}

/** `GET /api/flow/roles`. */
export type RoleRow = { name: string; title: string; model?: string; skills: string[]; connections: string[]; used_by: { flow: string; node: string }[]; problems: Problem[] }
export type RolesPayload = { roles: RoleRow[] }

/** `GET /api/flow/runs/:run/nodes/:node/messages?index=`. `turn` says whose move it is. */
export type MessagesPayload = { messages: { n: number; by: "agent" | "person"; who?: string; at: string; text: string }[]; turn: "agent" | "person"; turns: number; max_turns?: number; draft?: Json }
/** `GET /api/flow/runs/:run/nodes/:node/proposals`. `model` is left out until one is picked. */
export type ProposalsPayload = { proposals: { id: string; output?: Json; model?: string; picked?: boolean; why?: string; error?: NodeError }[] }
