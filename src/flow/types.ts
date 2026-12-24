// The contract every part of OpenFlow shares. docs/FLOWS.md explains the semantics; this file is the shape.
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

// ---- definition: .flows/flows/<name>.yaml ------------------------------------------------------------------
/**
 * How a value is shown and asked for. It does not change which values are valid, with one rule: a `date`, `datetime`,
 * `email` or `url` given as a run input or by a person must be written as one. An agent is held to these four in its output; other outputs are not checked for them.
 */
export type Format = "multiline" | "markdown" | "code" | "diff" | "date" | "datetime" | "duration" | "email" | "url" | "money" | "percent" | "list"
/** `unit`: a currency code with `money` (EUR), else a word after the number (kg, pages). `duration` is in seconds. */
export type Look = { title?: string; format?: Format; unit?: string }

export type InputSpec = Look & {
  /** With `format: list` (type json): the choices offered. Without it the person types the entries. */
  items?: string[]
  type: "string" | "number" | "boolean" | "json"
  description?: string
  required?: boolean
  default?: Json
  enum?: Json[]
  /** The value is the id of a record of this kind. `when`, over `record`, says which records are offered. */
  kind?: string
  when?: string
}

export type Retry = { max: number; delay_ms: number; backoff: number }
/** What happens to a node that was running when the host died. */
export type OnInterrupt = "rerun" | "ask" | "fail"

/** `key` and `needs` are expressions over `item`. An item starts once the items it needs succeeded; it is skipped when one of them did not. */
export type ForEach = { items: string; max_parallel: number; on_error?: "continue" | "stop"; /** Succeeds with null for the items that failed. */ allow_failed?: boolean; key?: string; needs?: string; /** Expression over `item`. An item whose value this flow already finished in an earlier run is left out. */ once?: string }

export type NodeBase = {
  id: string
  title?: string
  description?: string
  /** `all` waits for every forward incoming edge to resolve; `any` starts on the first one taken. */
  join: "all" | "any"
  retry: Retry
  timeout_ms?: number
  on_interrupt: OnInterrupt
  /** Run the node once per item. The output becomes an array in item order. `item` and `index` are in scope. */
  for_each?: ForEach
  /** Globs of files, relative to the node's folder, copied into the run when the node succeeds. */
  artifacts?: string[]
  /** No output from the process or agent for this long is a failure with code `idle`. */
  idle_timeout_ms?: number
  /** Canvas position written by the editor. Never read by the engine. */
  ui?: { x: number; y: number }
}

/** A small JSON-schema subset: type, properties, required, items, enum. */
export type OutputSchema = Look & { type: "object" | "array" | "string" | "number" | "boolean"; properties?: Record<string, OutputSchema>; required?: string[]; items?: OutputSchema; enum?: Json[]; description?: string }

export type AgentNode = NodeBase & {
  type: "agent"
  /** Name in config.yaml `providers`. */
  provider: string
  model?: string
  /** Models tried in order after a provider failure. */
  fallback_models: string[]
  /** Agent profile known to the provider (an opencode agent name). */
  agent?: string
  system?: string
  prompt: string
  skills: string[]
  output?: OutputSchema
  /** `worktree` gives the node its own git worktree and branch. `worktree_of` reuses the one of another node. */
  isolation: "none" | "worktree"
  worktree_of?: string
  /** `read`: the node must not change files. The engine compares the tree before and after and fails with `wrote_files`. */
  access?: "write" | "read"
  /** Node ids whose model family must differ from this one. */
  independent_of: string[]
  /** `new` starts a session per visit; `continue` sends later visits into the first session. */
  session: "new" | "continue"
  env: Record<string, string>
  /** Passed to the provider untouched. */
  options: { [key: string]: Json }
}

export type ScriptNode = NodeBase & {
  type: "script"
  /** Exactly one of `run` (a shell command) or `file` (a path under .flows/scripts/) is set. */
  run?: string
  file?: string
  args: string[]
  shell: string
  cwd?: string
  worktree_of?: string
  env: Record<string, string>
  stdin?: string
  /** `json` parses stdout; `text` gives {stdout, stderr, exit_code}. */
  output_as: "text" | "json"
  output?: OutputSchema
  /** Exit codes that count as success. */
  ok_codes: number[]
  sandbox: boolean
}

export type HumanOption = { id: string; label: string; description?: string; recommended?: boolean; /** Expression. The option is offered only when it is truthy; a request never carries it. */ when?: string; /** Fields that must be filled in to choose it. */ requires?: string[] }
export type HumanNode = NodeBase & {
  type: "human"
  prompt: string
  /** Default: approve and reject. The output is {choice, note, fields, by}. */
  options: HumanOption[]
  fields: Record<string, InputSpec>
  /** Who is asked: a name shown and sent in notifications. OpenFlow has one owner and does not check it. */
  assignee?: string
  /** A duration such as `2d`, or a template giving a date. */
  due?: string
  remind?: string
  /** Taken by itself when `due` passes. Without it a request stays open and is shown as late. */
  on_due?: string
}

export type SubflowNode = NodeBase & { type: "flow"; flow: string; inputs: Record<string, Json> }
/** Computes values from templates. The output is the resolved map. */
export type SetNode = NodeBase & { type: "set"; values: Record<string, Json>; /** Keys kept for later runs of this flow, read as `state.<key>`. */ save?: string[] }
/** Exactly one of `duration_ms` and `until` (a template giving a date or datetime). */
export type WaitNode = NodeBase & { type: "wait"; duration_ms?: number; until?: string }
export type HttpNode = NodeBase & { type: "http"; connection?: string; method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; query: Record<string, Json>; headers: Record<string, string>; body?: Json; output_as: "json" | "text" | "file"; output?: OutputSchema; ok_status?: number[] }
/** Calls one tool of an MCP server. */
export type ToolNode = NodeBase & { type: "tool"; connection: string; tool: string; arguments: Record<string, Json>; /** Left out: the server's readOnlyHint decides, else it is a write. */ effect?: "read" | "write"; output?: OutputSchema }
export type RecordAction = "create" | "update" | "get" | "find" | "delete"
export type RecordNode = NodeBase & { type: "record"; action: RecordAction; kind: string; /** The id of the record, a template. Not `id`, which names the node. */ record?: string; fields: Record<string, Json>; body?: string; where?: string; sort?: string; limit?: number; /** `get`: a missing record fails instead of giving null. */ required?: boolean }

export type FlowNode = AgentNode | ScriptNode | HumanNode | SubflowNode | SetNode | WaitNode | HttpNode | ToolNode | RecordNode
export type NodeType = FlowNode["type"]

export type EdgeOn = "success" | "failure" | "always" | "exhausted"
export type FlowEdge = {
  /** `from->to`, or `from->to#n` when the same pair appears more than once. */
  id: string
  from: string
  to: string
  on: EdgeOn
  /** Expression. The edge is taken only when it is truthy. */
  when?: string
  label?: string
  /** A loop edge sends the run back to `to`, at most `max` times. Without it an edge must not close a cycle. */
  loop?: Loop
}
/** `renew`: taking this edge gives the other loops inside its region their rounds back. */
export type Loop = { max: number; renew?: boolean }

export type ScheduleTrigger = { type: "schedule"; every_ms?: number; cron?: string; inputs: Record<string, Json> }
/** Starts when a run of one of `flows` ends. `when` and `inputs` see `run.{id,flow,status,inputs,outputs,error}`. */
export type FlowTrigger = { type: "flow"; flows: string[]; on: "succeeded" | "failed" | "finished"; when?: string; inputs: Record<string, Json> }
/** Starts when `branch` (default: the checked out one) moves. `inputs` see `git.{branch,before,after}`. */
export type GitTrigger = { type: "git"; branch?: string; paths?: string[]; inputs: Record<string, Json> }
/** Starts one run per new or changed file. `inputs` see `file.{path,name}`. */
export type FilesTrigger = { type: "files"; paths: string[]; on: "added" | "changed"; inputs: Record<string, Json> }
/** Starts on POST /hook/<flow>. `inputs` see `request.{body,query}`. `secret` names an entry of `secrets`. */
export type WebhookTrigger = { type: "webhook"; secret: string; inputs: Record<string, Json> }
export type Trigger = ScheduleTrigger | FlowTrigger | GitTrigger | FilesTrigger | WebhookTrigger

/** When a run goes over, it pauses with reason `budget`; resuming grants the same amount again. `day_cost_usd` covers every run of the flow since local midnight. */
export type Budget = { cost_usd?: number; tokens?: number; day_cost_usd?: number }

// ---- screens: ways to follow work, on a flow or on a domain (.flows/domains/<name>.yaml) ---------------------
export type BoardColumn = { id: string; title?: string; status?: RunStatus[]; nodes?: string[]; when?: string }
export type Screen = { id: string; title?: string; flows?: string[] } & (
  | { type: "graph"; flow?: string }
  | { type: "board"; columns: BoardColumn[]; card?: ValueColumn[] }
  | { type: "timeline"; days: number }
  | { type: "table"; columns: ValueColumn[] }
  | { type: "needs" }
  | { type: "connectors" }
  | { type: "metrics"; days: number }
  /** A page to start a flow from. `flow` is needed in a domain with more than one flow. */
  | { type: "form"; flow?: string; intro?: string; submit?: string }
  /** What runs wrote, read as pages. `value` is an expression; runs where it is null or fails are left out. */
  | { type: "documents"; value: string; name?: string; format?: Format }
  /** Runs on the day `date` gives (default: the day they were created), and what schedules will start. */
  | { type: "calendar"; date?: string }
  /** Other screens of the same owner side by side. A dashboard cannot hold a dashboard or a form. */
  | { type: "dashboard"; blocks: DashboardBlock[] }
  | { type: "records"; kind: string; view: RecordView; group_by?: string; date_field?: string; columns?: string[]; where?: string }
)
/** `value` is an expression over run, nodes and inputs. */
export type ValueColumn = Look & { title: string; value: string }
export type DashboardBlock = { screen: string; width: "full" | "half" | "third" }
export type RecordView = "board" | "table" | "calendar" | "tree"

// ---- records: .flows/kinds/<kind>.yaml describes them, .flows/records/<kind>/<id>.md holds one each -----------
export type FieldSpec = InputSpec | { type: "link"; kind: string; many?: boolean; description?: string; required?: boolean }
export type RecordStatus = { id: string; title?: string; done?: boolean }
export type KindDef = { version: 1; name: string; title?: string; description?: string; prefix: string; statuses: RecordStatus[]; fields: Record<string, FieldSpec>; title_field: string }
export type LoadedKind = { name: string; file: string; def?: KindDef; problems: Problem[]; hash: string }
export type FlowRecord = { id: string; kind: string; title: string; status: string; fields: Record<string, Json>; body: string; created_at: string; updated_at: string; /** The run, or `owner`, that wrote it last. */ updated_by: string; hash: string }

export type ScreenType = Screen["type"]
export type DomainDef = { version: 1; name: string; title?: string; description?: string; color?: string; flows: string[]; screens: Screen[]; budget?: { day_cost_usd?: number } }
export type LoadedDomain = { name: string; file: string; def?: DomainDef; problems: Problem[]; hash: string }

export type FlowDef = {
  version: 1
  name: string
  title?: string
  description?: string
  inputs: Record<string, InputSpec>
  concurrency: number
  timeout_ms?: number
  budget?: Budget
  triggers: Trigger[]
  /** Default: one `graph` screen. */
  screens?: Screen[]
  /** Expressions or templates over node outputs. Default: outputs of the nodes with no outgoing forward edge. */
  outputs?: Record<string, Json>
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export type Problem = { path: string; message: string; severity: "error" | "warning"; line?: number; column?: number }
export type LoadedFlow = { name: string; file: string; def?: FlowDef; problems: Problem[]; hash: string }

// ---- project config: .flows/config.yaml --------------------------------------------------------------------
export type ProviderConfig =
  | { type: "opencode"; model?: string; agent?: string; url?: string; password_env?: string; bin?: string }
  | { type: "command"; command: string[]; model?: string; prompt: "stdin" | "arg"; result: "text" | "json"; result_path?: string; session_path?: string; cost_path?: string; resume_args?: string[]; env: Record<string, string>; sandbox: boolean }
  | { type: "mock"; model?: string; script?: string; /** How many items each array of a made-up reply has; none by default. */ items?: number }

export type FlowsConfig = {
  version: 1
  /** Runs and executions across every flow of this instance. */
  max_runs: number
  max_executions: number
  default_provider?: string
  providers: Record<string, ProviderConfig>
  families: { contains: string; family: string }[]
  worktrees_dir?: string
  base_branch?: string
  runs: { keep_days: number }
  sandbox: { network: "allow" | "deny"; env_allow: string[]; deny_read: string[]; allow_read: string[] }
  web: { port?: number }
  /** Names usable as an agent node's `model`. The first is the model, the others its fallbacks. */
  models?: Record<string, string[]>
  /** `day_cost_usd` counts every run started or resumed since local midnight. */
  limits?: { run_cost_usd?: number; run_tokens?: number; day_cost_usd?: number; /** Per provider id, such as `xai`. */ day_cost_by_provider?: Record<string, number>; unpriced?: "ask" | "allow" }
  notify?: Notify[]
  connections?: Record<string, Connection>
  /** A secret comes from the environment or from .flows/secrets.env, which git ignores. It is read as `secret.<name>`. */
  secrets?: Record<string, { env: string }>
}
export type Connection = { title?: string; timeout_ms?: number } & (
  | { type: "http"; base_url: string; headers: Record<string, string> }
  | { type: "mcp"; url: string; headers: Record<string, string> }
  | { type: "mcp"; command: string[]; env: Record<string, string>; sandbox: boolean }
)
export type NotifyOn = "needs" | "failed" | "succeeded" | "paused"
export type Notify = { on: NotifyOn[]; flows?: string[] } & ({ command: string[] } | { url: string; secret_env?: string })

// ---- runtime -----------------------------------------------------------------------------------------------
export type RunStatus = "queued" | "running" | "waiting" | "paused" | "succeeded" | "failed" | "cancelled"
/** `skipped`: every incoming edge resolved and none was taken. */
export type NodeStatus = "pending" | "running" | "waiting" | "retrying" | "interrupted" | "succeeded" | "failed" | "skipped" | "cancelled"
export type EdgeStatus = "pending" | "taken" | "not_taken"

export type NodeError = { code: string; message: string; retryable?: boolean; /** The server asked to wait at least this long. */ retry_after_ms?: number }
export type Usage = { input_tokens?: number; output_tokens?: number; cost_usd?: number }

export type Attempt = { n: number; started_at: string; ended_at?: string; status: "running" | "succeeded" | "failed" | "cancelled" | "interrupted"; error?: NodeError; session?: string; model?: string; usage?: Usage; exit_code?: number }
export type HumanRequest = { prompt: string; options: HumanOption[]; fields: Record<string, InputSpec>; since: string; kind: "human" | "interrupted"; assignee?: string; due?: string; remind?: string; on_due?: string }

/** `path` is relative to the run folder. */
export type Artifact = { name: string; path: string; size: number; type: string; visit: number; index?: number }

export type NodeState = {
  id: string
  status: NodeStatus
  /** The run is paused and this node has nothing at work: its `status` is `waiting`, and no person is asked about it. */
  held?: boolean
  /** Times the node was started, loops included. The first is 1. */
  visit: number
  attempts: Attempt[]
  output?: Json
  error?: NodeError
  request?: HumanRequest
  /** Runs started by a `flow` node, one per item with for_each. */
  children: string[]
  items?: { total: number; done: number; failed: number; skipped?: number }
  worktree?: { path: string; branch: string; base: string }
  artifacts?: Artifact[]
  /** The writes of an `http` or `tool` node that left, in any visit, by item: what `retry` may send again. */
  sent?: { index?: number; ok: boolean }[]
  failed?: { index: number; error: NodeError; name?: string }[]
  model?: string
  started_at?: string
  ended_at?: string
}

export type RunState = {
  id: string
  flow: string
  title?: string
  status: RunStatus
  def: FlowDef
  inputs: Record<string, Json>
  outputs?: Json
  /** On a succeeded run that a condition stopped: the last node that ran and the edges not taken. */
  note?: string
  error?: NodeError & { node?: string }
  parent?: { run: string; node: string; index?: number }
  trigger: "manual" | "schedule" | "parent" | "agent" | "flow" | "git" | "files" | "webhook"
  /** The run whose end started this one, and how many such steps led here. */
  cause?: { run: string; depth: number }
  pause?: { reason: "owner" | "budget" | "provider"; message?: string; /** With `provider`: the suspended ones it waits for. */ providers?: string[] }
  nodes: Record<string, NodeState>
  edges: Record<string, { status: EdgeStatus; loops: number }>
  usage: Usage
  created_at: string
  /** The start of the current execution: a retry resets it, and timeouts count from it. */
  started_at?: string
  /** Set by a retry: the first start. Elapsed times shown to a person count from `first_started_at ?? started_at`. */
  first_started_at?: string
  ended_at?: string
  seq: number
}

export type FlowEvent = { seq: number; ts: string; type: string; data: Record<string, unknown>; prev: string; hash: string }

// ---- provider adapter --------------------------------------------------------------------------------------
export type AgentRequest = {
  run: string
  node: string
  visit: number
  attempt: number
  title: string
  cwd: string
  /** Project root; `.flows/` lives here and must stay read-only to the agent. */
  root: string
  model?: string
  agent?: string
  system?: string
  /** Final prompt: templates resolved, skills and the output contract already appended by the engine. */
  prompt: string
  session?: string
  env: Record<string, string>
  options: { [key: string]: Json }
  isolated: boolean
  /** `access: read`: the provider passes what it can to keep the agent from writing. */
  readonly?: boolean
}
export type AgentResult = { text: string; session?: string; model?: string; usage?: Usage }
/** `activity` only says the agent is alive, for `idle_timeout`. */
export type AgentEvent = { kind: "text" | "tool" | "status" | "activity"; text: string; session?: string }
/** Throw ProviderError for failures. Honour `signal`: stop the work and reject. */
export interface AgentProvider {
  readonly name: string
  run(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult>
  /** One line per problem; empty when the provider is usable. */
  check?(): Promise<string[]>
  close?(): Promise<void>
}
export class ProviderError extends Error {
  readonly code: string
  /** `provider` failures move on to the next fallback model. */
  readonly kind: "provider" | "agent"
  readonly retryable: boolean
  constructor(code: string, message: string, kind: "provider" | "agent" = "agent", retryable = true) {
    super(message)
    this.name = "ProviderError"
    this.code = code
    this.kind = kind
    this.retryable = retryable
  }
}

// ---- owner gestures: files in .flows/inbox/, applied by the process that holds .flows/.lock ----------------
export type Gesture =
  | { type: "start"; flow: string; inputs: Record<string, Json>; run?: string; title?: string; trigger?: "manual" | "agent" | "webhook" }
  | { type: "decide"; run: string; node: string; index?: number; visit?: number; choice: string; note?: string; fields?: Record<string, Json>; by?: string }
  | { type: "cancel"; run: string; note?: string }
  | { type: "pause"; run: string }
  | { type: "resume"; run: string }
  /** Restart a finished or failed run from `node`; upstream outputs are kept. */
  | { type: "retry"; run: string; node?: string; /** Run every item of a fan-out again, not only those that did not succeed. */ all?: boolean; /** Yes, send the writes again that the run already sent. */ resend?: boolean }
  /** A person's change to a record. `base` is the hash they saw. */
  | { type: "record"; action: "create" | "update" | "delete"; kind: string; id?: string; title?: string; status?: string; fields?: Record<string, Json>; body?: string; base?: string }
