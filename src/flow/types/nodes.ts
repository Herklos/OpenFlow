// A flow: its nodes, edges and triggers.
import type { Json } from "./json.ts"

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
  /** `table` is for the fields of a question: rows with `columns`, a list of maps. */
  type: "string" | "number" | "boolean" | "json" | "table"
  columns?: FileColumn[]
  description?: string
  required?: boolean
  default?: Json
  enum?: Json[]
  /** With `type: number`: a value written or answered stays within these. */
  min?: number
  max?: number
  /** About a person: left out of knowledge sources, digests, notifications and evaluation cases. */
  personal?: boolean
  /** On a field of a question: the value names one of `people`, and their id is kept. */
  person?: boolean
  /** The value is the id of a record of this kind. `when`, over `record`, says which records are offered. */
  kind?: string
  when?: string
  /** With `kind`: a new record whose email, phone or name matches one of these is offered it. */
  like?: boolean
}

export type Retry = { max: number; delay_ms: number; backoff: number }
/** What happens to a node that was running when the host died. */
export type OnInterrupt = "rerun" | "ask" | "fail"

/** `key` and `needs` are expressions over `item`. An item starts once the items it needs succeeded; it is skipped when one of them did not. */
export type ForEach = { items: string; max_parallel: number; on_error?: "continue" | "stop"; /** Succeeds with null for the items that failed. */ allow_failed?: boolean; key?: string; needs?: string; /** Expression over `item`. An item for which it is false is skipped: not run, its output null. */ when?: string; /** Expression over `item`. An item whose value this flow already finished in an earlier run is left out. */ once?: string }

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

/** One entry of `connections:`. `tools` are names, `*` matches any text; left out, every tool. */
export type ConnectionGrant = { name: string; tools?: string[]; write: "refuse" | "ask" | "allow" }

/** `standing` is the body of the role, pinned with the run; the role's settings are already on the node. */
export type RoleUse = { role?: string; standing?: string }

export type Judge = RoleUse & { attach?: string[]; attach_skip?: boolean; model?: string; fallback_models: string[]; system?: string; prompt: string; skills: string[] }
/** Several attempts at one agent step, of which one is picked. */
export type Proposals = {
  count: number
  /** Taken in turn: the first proposal the first model, and so on round. */
  models?: string[]
  /** `models` with the names of config.yaml resolved, as a run pins them. */
  choices?: { model: string; fallback_models: string[] }[]
  pick: "judge" | "person" | "first_valid"
  /** `first_valid`: an expression over `output`. */
  check?: string
  judge?: Judge
}

/** `read`: the node must not change files; the engine compares the tree and fails with `wrote_files`. `none`: no tool. `files`: it reads these and nothing else. */
export type Access = "write" | "read" | "none" | { files: string[] }

export type AgentNode = NodeBase & RoleUse & {
  proposals?: Proposals
  /** Connections whose tools the agent may call while it works. */
  connections?: ConnectionGrant[]
  /** Calls of those tools in one attempt. Default 100. */
  max_tool_calls?: number
  type: "agent"
  /** The most one attempt may cost. */
  max_cost_usd?: number
  /** After this much work the call at work is stopped, and the same session is asked for its answer. Once an attempt. */
  finish_after_ms?: number
  /** Templates naming files of the project or kept files of an earlier step, sent with the prompt. */
  attach?: string[]
  /** `attach: { unsupported: skip }`. */
  attach_skip?: boolean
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
  /** The best passages of these sources are put in the prompt. */
  knowledge?: KnowledgeUse[]
  output?: OutputSchema
  /** `worktree` gives the node its own git worktree and branch. `worktree_of` reuses the one of another node. */
  isolation: "none" | "worktree"
  worktree?: WorktreeOf
  worktree_of?: string
  /** How long the model may think, in the words of its provider: low, high, ... Only opencode takes it. */
  effort?: string
  access?: Access
  /** Node ids whose model family must differ from this one. */
  independent_of: string[]
  /** `independent_of: { nodes, at_least }`. Left out: `independence` of the config. */
  independent_at_least?: "maker" | "model"
  /** `new` starts a session per visit; `continue` sends later visits into the first session. */
  session: "new" | "continue"
  env: Record<string, string>
  /** Passed to the provider untouched. */
  options: { [key: string]: Json }
}

/** Templates. `from` starts the node's own branch there; `branch` works on that branch itself. */
export type WorktreeOf = { repository?: string; from?: string; branch?: string }

/** `query` is a template; without it the node's prompt is the question. */
export type KnowledgeUse = { source: string; query?: string; limit?: number; max_chars?: number }
/** The output is a list of {address, source, title, text, score}. */
export type SearchNode = NodeBase & { type: "search"; in: string[]; query: string; limit?: number; max_chars?: number }

export type ScriptNode = NodeBase & {
  type: "script"
  /** Exactly one of `run` (a shell command) or `file` (a path under .flows/scripts/) is set. */
  run?: string
  file?: string
  args: string[]
  shell: string
  cwd?: string
  isolation?: "none" | "worktree"
  worktree?: WorktreeOf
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

export type HumanOption = { id: string; label: string; description?: string; recommended?: boolean; /** Expression. The option is offered only when it is truthy; a request never carries it. */ when?: string; /** Fields that must be filled in to choose it. */ requires?: string[]; /** How many different people have to choose it. */ approvals?: number; /** While the config names no people, the one owner is enough; a request never carries it. */ alone?: boolean }
export type HumanNode = NodeBase & {
  type: "human"
  prompt: string
  /** Default: approve and reject. The output is {choice, note, fields, by}. */
  options: HumanOption[]
  fields: Record<string, InputSpec>
  /** Templates giving files to look at while deciding. */
  show?: string[]
  /** Names of `fields` to check first, or templates giving one or a list. */
  uncertain?: string[]
  /** Who is asked: a person or group of `people` in the config, who alone may answer, or a name that is only shown. A template. */
  assignee?: string
  /** Who may not answer, such as the one who asked. A template. */
  except?: string
  /** A duration such as `2d`, or a template giving a date. */
  due?: string
  remind?: string
  /** Taken by itself when `due` passes. Without it a request stays open and is shown as late. */
  on_due?: string
  /** The question is answered at the desk only. */
  phone?: false
}

/** A person and an agent talk until the person ends it with one of `options`. With `output`, the agent then writes it and the person confirms. */
export type ChatNode = NodeBase & RoleUse & {
  type: "chat"
  /** The most one attempt may cost. */
  max_cost_usd?: number
  attach?: string[]
  /** `attach: { unsupported: skip }`. */
  attach_skip?: boolean
  provider: string
  model?: string
  fallback_models: string[]
  agent?: string
  system?: string
  /** The instructions of the agent, not a message to the person. */
  prompt: string
  skills: string[]
  output?: OutputSchema
  /** Who speaks first. */
  opens: "agent" | "person"
  /** How many times the agent answers at most. */
  max_turns: number
  options: HumanOption[]
  assignee?: string
  /** Counted from the first question of the conversation. */
  due?: string
  remind?: string
  knowledge?: KnowledgeUse[]
  connections?: ConnectionGrant[]
  max_tool_calls?: number
  access?: Access
  worktree_of?: string
  env: Record<string, string>
}

export type SubflowNode = NodeBase & { type: "flow"; flow: string; inputs: Record<string, Json> }
/** Computes values from templates. The output is the resolved map. */
export type SetNode = NodeBase & { type: "set"; values: Record<string, Json>; /** Keys kept for later runs of this flow, read as `state.<key>`. */ save?: string[] }
/** A record of a kind: the one `id` (a template) names, or the first for which `when` holds. */
export type WaitRecord = { kind: string; id?: string; when?: string }
/** A question asked of a connection `every_ms`, until `when` holds over `result`. It only reads. */
export type WaitCheck = Pick<PollTrigger, "every_ms" | "connection" | "tool" | "arguments" | "effect" | "get" | "query"> & { when: string }
/** A file of the project, once its size holds still. `paths` are globs, and may be templates. */
export type WaitFiles = { paths: string[]; when?: string }
export type WaitFor = { record: WaitRecord } | { check: WaitCheck } | { files: WaitFiles }
/** Exactly one of `duration_ms`, `until` (a template giving a date or datetime) and `for`. With `for` the output is {arrived, record | result | file}. */
export type WaitNode = NodeBase & { type: "wait"; duration_ms?: number; until?: string; for?: WaitFor; /** With `for`: a duration or a date, after which the run goes on with `arrived: false`. */ up_to?: string }
export type HttpNode = NodeBase & { type: "http"; connection?: string; method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; query: Record<string, Json>; headers: Record<string, string>; body?: Json; /** Sent as a form (`multipart/form-data`) with the fields of `body`: by field, what `attach` may name. */ files?: Record<string, Json>; /** One file as the whole body. */ body_file?: string; output_as: "json" | "text" | "file"; output?: OutputSchema; ok_status?: number[]; /** A list in pages: `body` is then the joined list. */ pages?: { items: string; next?: string; query?: Record<string, string>; max: number } }
/** Calls one tool of an MCP server. */
export type ToolNode = NodeBase & { type: "tool"; connection: string; tool: string; arguments: Record<string, Json>; /** Left out: the server's readOnlyHint decides, else it is a write. */ effect?: "read" | "write"; output?: OutputSchema }
export type RecordAction = "create" | "update" | "get" | "find" | "delete" | "note" | "duplicates" | "merge" | "ignore"
export type RecordNode = NodeBase & { type: "record"; action: RecordAction; kind: string; /** The id of the record, a template. Not `id`, which names the node. */ record?: string; fields: Record<string, Json>; body?: string; /** `update`: amounts added to number fields, once for one run, node and item. */ add?: Record<string, Json>; /** `create`: the field by which a record is already there, and is then updated. */ key?: string; /** The text of a `note`. */ text?: string; /** `merge` and `ignore`: the other record, a template. */ with?: string; where?: string; sort?: string; limit?: number; /** `get`: a missing record fails instead of giving null. */ required?: boolean }

export type FileAction = "read" | "write" | "append" | "list" | "move" | "copy"
/** `pdf` to `image` are read through a converter; `docx`, `pdf` and `html` are written from Markdown. */
export type FileFormat = "text" | "json" | "yaml" | "csv" | "markdown" | "pdf" | "docx" | "xlsx" | "odt" | "image" | "html" | "eml" | "ics"
export type FileColumn = Look & { name: string; type: "string" | "number" | "boolean" | "date" | "datetime" | "json"; /** An empty cell is refused. */ required?: boolean; enum?: string[] }
/** Reads and changes files under the run's folder: the project, or the worktree named by `worktree_of`. Exactly one of `path` and `glob`. */
export type FileNode = NodeBase & { type: "file"; action: FileAction; path?: string; glob?: string; /** Left out: guessed from the name. */ format?: FileFormat; content?: Json; /** `move` and `copy`: the new path, or with a `/` at the end the folder. */ to?: string; columns?: FileColumn[]; /** CSV without a first row of names. */ header?: boolean; delimiter?: string; worktree_of?: string; output?: OutputSchema; /** `write` of a document: a reference .docx, or for html a stylesheet. */ template?: string; /** False: an empty path, a missing file or a missing converter gives null. */ required?: boolean; /** `read` of a picture or a scanned PDF: the language of its text, and whether to read it at all. */ lang?: string; ocr?: "off" }

export type FlowNode = AgentNode | ScriptNode | HumanNode | SubflowNode | SetNode | WaitNode | HttpNode | ToolNode | RecordNode | FileNode | SearchNode | ChatNode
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

/** `while_waiting: start`: a last run that only waits for people does not hold back the next one. */
export type ScheduleTrigger = { type: "schedule"; every_ms?: number; cron?: string; while_waiting?: "start"; inputs: Record<string, Json> }
/** Starts when a run of one of `flows` ends. `when` and `inputs` see `run.{id,flow,status,inputs,outputs,error}`. */
export type FlowTrigger = { type: "flow"; flows: string[]; on: "succeeded" | "failed" | "finished"; when?: string; inputs: Record<string, Json> }
/** Starts when `branch` (default: the checked out one) moves. `inputs` see `git.{branch,before,after}`. */
export type GitTrigger = { type: "git"; branch?: string; paths?: string[]; inputs: Record<string, Json> }
/** Starts one run per new or changed file. `inputs` see `file.{path,name}`. */
export type FilesTrigger = { type: "files"; paths: string[]; on: "added" | "changed"; inputs: Record<string, Json> }
/** Starts on POST /hook/<flow>. `inputs` see `request.{body,query}`. `secret` names an entry of `secrets`. */
export type WebhookTrigger = { type: "webhook"; secret: string; inputs: Record<string, Json> }
/** Asks a connection what there is, and starts a run for each item not seen before. Exactly one of `tool` (mcp) and `get` (http). */
export type PollTrigger = { type: "poll"; every_ms: number; connection: string; tool?: string; arguments?: Record<string, Json>; /** With `tool`: the person says it only reads, for a server that does not. */ effect?: "read"; get?: string; query?: Record<string, Json>; items: string; key: string; when?: string; inputs: Record<string, Json>; max: number; backlog?: boolean }
/** One run for each date of the records of a kind that repeats, `before` it. */
export type OccurrenceTrigger = { type: "occurrence"; kind: string; before?: string; inputs: Record<string, Json> }
/** A run for a record: `created`, `changed`, or `becomes`: `when` holds now and did not before. */
export type RecordTrigger = { type: "record"; kind: string; on: "becomes" | "created" | "changed"; when?: string; inputs: Record<string, Json> }
export type Trigger = RecordTrigger | ScheduleTrigger | FlowTrigger | GitTrigger | FilesTrigger | WebhookTrigger | PollTrigger | OccurrenceTrigger

/** When a run goes over, it pauses with reason `budget`; resuming grants the same amount again. `day_cost_usd` covers every run of the flow since local midnight. */
export type Budget = { cost_usd?: number; tokens?: number; day_cost_usd?: number; /** What becomes of a call at work when a cap is passed. Default `stop`. */ on_over?: OnOver }
export type OnOver = "stop" | "finish"
