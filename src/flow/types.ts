// The contract every part of OpenFlow shares. docs/FLOWS.md explains the semantics; this file is the shape.
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

// ---- definition: .flows/flows/<name>.yaml ------------------------------------------------------------------
export type InputSpec = {
  type: "string" | "number" | "boolean" | "json"
  description?: string
  required?: boolean
  default?: Json
  enum?: Json[]
}

export type Retry = { max: number; delay_ms: number; backoff: number }
/** What happens to a node that was running when the host died. */
export type OnInterrupt = "rerun" | "ask" | "fail"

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
  for_each?: { items: string; max_parallel: number }
  /** Canvas position written by the editor. Never read by the engine. */
  ui?: { x: number; y: number }
}

/** A small JSON-schema subset: type, properties, required, items, enum. */
export type OutputSchema = { type: "object" | "array" | "string" | "number" | "boolean"; properties?: Record<string, OutputSchema>; required?: string[]; items?: OutputSchema; enum?: Json[]; description?: string }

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

export type HumanOption = { id: string; label: string; description?: string; recommended?: boolean }
export type HumanNode = NodeBase & {
  type: "human"
  prompt: string
  /** Default: approve and reject. The output is {choice, note, fields, by}. */
  options: HumanOption[]
  fields: Record<string, InputSpec>
}

export type SubflowNode = NodeBase & { type: "flow"; flow: string; inputs: Record<string, Json> }
/** Computes values from templates. The output is the resolved map. */
export type SetNode = NodeBase & { type: "set"; values: Record<string, Json> }
export type WaitNode = NodeBase & { type: "wait"; duration_ms: number }

export type FlowNode = AgentNode | ScriptNode | HumanNode | SubflowNode | SetNode | WaitNode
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
  loop?: { max: number }
}

export type Trigger = { type: "schedule"; every_ms?: number; cron?: string; inputs: Record<string, Json> }

export type FlowDef = {
  version: 1
  name: string
  title?: string
  description?: string
  inputs: Record<string, InputSpec>
  concurrency: number
  timeout_ms?: number
  triggers: Trigger[]
  /** Expressions or templates over node outputs. Default: outputs of the nodes with no outgoing forward edge. */
  outputs?: Record<string, Json>
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export type Problem = { path: string; message: string; severity: "error" | "warning" }
export type LoadedFlow = { name: string; file: string; def?: FlowDef; problems: Problem[]; hash: string }

// ---- project config: .flows/config.yaml --------------------------------------------------------------------
export type ProviderConfig =
  | { type: "opencode"; model?: string; agent?: string; url?: string; password_env?: string; bin?: string }
  | { type: "command"; command: string[]; model?: string; prompt: "stdin" | "arg"; result: "text" | "json"; result_path?: string; session_path?: string; cost_path?: string; resume_args?: string[]; env: Record<string, string>; sandbox: boolean }
  | { type: "mock"; model?: string; script?: string }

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
}

// ---- runtime -----------------------------------------------------------------------------------------------
export type RunStatus = "queued" | "running" | "waiting" | "paused" | "succeeded" | "failed" | "cancelled"
/** `skipped`: every incoming edge resolved and none was taken. */
export type NodeStatus = "pending" | "running" | "waiting" | "retrying" | "interrupted" | "succeeded" | "failed" | "skipped" | "cancelled"
export type EdgeStatus = "pending" | "taken" | "not_taken"

export type NodeError = { code: string; message: string; retryable?: boolean }
export type Usage = { input_tokens?: number; output_tokens?: number; cost_usd?: number }

export type Attempt = { n: number; started_at: string; ended_at?: string; status: "running" | "succeeded" | "failed" | "cancelled" | "interrupted"; error?: NodeError; session?: string; model?: string; usage?: Usage; exit_code?: number }
export type HumanRequest = { prompt: string; options: HumanOption[]; fields: Record<string, InputSpec>; since: string; kind: "human" | "interrupted" }

export type NodeState = {
  id: string
  status: NodeStatus
  /** Times the node was started, loops included. The first is 1. */
  visit: number
  attempts: Attempt[]
  output?: Json
  error?: NodeError
  request?: HumanRequest
  /** Runs started by a `flow` node, one per item with for_each. */
  children: string[]
  items?: { total: number; done: number; failed: number }
  worktree?: { path: string; branch: string; base: string }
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
  error?: NodeError & { node?: string }
  parent?: { run: string; node: string; index?: number }
  trigger: "manual" | "schedule" | "parent" | "agent"
  nodes: Record<string, NodeState>
  edges: Record<string, { status: EdgeStatus; loops: number }>
  usage: Usage
  created_at: string
  started_at?: string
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
}
export type AgentResult = { text: string; session?: string; model?: string; usage?: Usage }
export type AgentEvent = { kind: "text" | "tool" | "status"; text: string; session?: string }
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
  | { type: "start"; flow: string; inputs: Record<string, Json>; run?: string; title?: string; trigger?: "manual" | "agent" }
  | { type: "decide"; run: string; node: string; index?: number; visit?: number; choice: string; note?: string; fields?: Record<string, Json>; by?: string }
  | { type: "cancel"; run: string; note?: string }
  | { type: "pause"; run: string }
  | { type: "resume"; run: string }
  /** Restart a finished or failed run from `node`; upstream outputs are kept. */
  | { type: "retry"; run: string; node?: string }
