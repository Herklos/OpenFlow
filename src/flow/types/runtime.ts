// A run as it is folded from its journal, and what a person can do to it.
import type { FlowDef } from "./project.ts"
import type { HumanOption, InputSpec } from "./nodes.ts"
import type { Json } from "./json.ts"

// ---- runtime -----------------------------------------------------------------------------------------------
export type RunStatus = "queued" | "running" | "waiting" | "paused" | "succeeded" | "failed" | "cancelled"
/** `skipped`: every incoming edge resolved and none was taken. */
export type NodeStatus = "pending" | "running" | "waiting" | "retrying" | "interrupted" | "succeeded" | "failed" | "skipped" | "cancelled"
export type EdgeStatus = "pending" | "taken" | "not_taken"

export type NodeError = { code: string; message: string; retryable?: boolean; /** The server asked to wait at least this long. */ retry_after_ms?: number }
/** `estimated_usd`: the part of `cost_usd` that is a guess, for calls stopped before their provider said what they cost. */
export type Usage = { input_tokens?: number; output_tokens?: number; cost_usd?: number; estimated_usd?: number }

export type Attempt = { n: number; /** The item, of a node with `for_each` or `proposals`. */ index?: number; started_at: string; ended_at?: string; status: "running" | "succeeded" | "failed" | "cancelled" | "interrupted"; error?: NodeError; session?: string; model?: string; /** The command has no `{model}`: `model` is what the config names, and what answered is not known. */ model_unused?: true; usage?: Usage; exit_code?: number }
/** A file named by `show`, as it was when the question was asked. */
export type ShownFile = {
  name: string
  /** In the project, or the path of a kept file (`kept`). */
  path: string
  type?: string
  size?: number
  /** Left out for a file too large to be served. */
  sha256?: string
  kept?: true
  missing?: true
  /** Why a missing file could not be looked at. */
  why?: string
  /** Set by readers: the file is no longer the one hashed. */
  changed?: boolean
}
export type PhoneRef = { id: string; name: string }
export type HumanRequest = { shown?: ShownFile[]; /** Files `show` named beyond those listed. */ shown_more?: number; prompt: string; options: HumanOption[]; fields: Record<string, InputSpec>; /** Names of `fields` that may have been read wrong. */ uncertain?: string[]; since: string; kind: "human" | "interrupted" | "tool"; /** With `tool`: the write an agent asks to make, with its exact arguments. */ call?: { connection: string; tool: string; arguments: Record<string, Json>; writes?: boolean; description?: string }; assignee?: string; except?: string; /** Those who chose an option that needs more people, with the values they saw. */ approvals?: { by: string; at: string; choice: string; note: string; fields: Record<string, Json> }[]; due?: string; remind?: string; on_due?: string; chat?: ChatTurn; /** The person picks one of the proposals: the options are their ids. */ picking?: boolean }
/** Set on the question of a `chat` node: it is the person's turn. `prompt` is what to read. */
export type ChatTurn = {
  /** Replies of the agent so far. */
  turns: number
  /** `max_turns` is reached: only a choice is left, or a change to `draft`. */
  full?: boolean
  /** Why the last reply, or the writing of the output, failed. */
  error?: string
  /** The output the agent wrote, waiting to be confirmed, and the option chosen. */
  draft?: Json
  choice?: string
  /** Nobody was told of this conversation yet, or something needs attention. */
  notify?: boolean
}

export type ChatMessage = { by: "agent" | "person"; /** The person, where `people` tells them apart. */ who?: string; text: string; at: string; usage?: Usage; model?: string }
/** The conversation of a `chat` node, or of one item of it. */
export type ChatState = {
  index?: number
  messages: ChatMessage[]
  /** The agent is at work: what is said now is answered in its next turn. */
  replying: boolean
  turns: number
  /** Ended: the person chose, and confirmed the output when there is one. */
  done?: boolean
  /** The option chosen, while the output is written or waits for confirmation. */
  ending?: { choice: string; note: string; by: string }
  /** The written output that waits for the person to confirm it. */
  draft?: Json
  /** The output the person asked to change when no further reply was left: it is written again, and not talked about. */
  wrong?: Json
  error?: NodeError
  /** The provider's session, continued by the next turn. Without it the messages are replayed. */
  session?: string
  /** How many messages the running reply was given. */
  asked?: number
  /** When the person was first asked: `due` and `remind` count from here. */
  since?: string
  reminded?: boolean
}

/** `path` is relative to the run folder. */
export type Artifact = { name: string; path: string; size: number; type: string; visit: number; index?: number }

/** One of the proposals of an agent node. `model` is there once one of them is picked. */
export type Proposal = { id: string; index: number; output?: Json; model?: string; picked?: boolean; why?: string; error?: NodeError }

/** `paused`: the run is. The others: a step is due and there is no room for it, or its provider is suspended. */
export type HeldWhy = "paused" | "slots" | "flow_slots" | "cap" | "provider" | "runs"
/** `for`: the number of places, the level of the cap (`flow:build`), or the provider. */
export type Held = { why: HeldWhy; for?: string; since: string }

/** `problem`: why it cannot be looked for now, such as a service that does not answer. */
export type Awaits = { what: string; since: string; until?: string; problem?: string }

/** `chosen`: the branch was there before the run, so it is never deleted. `repository` and `checkout`: another repository, by name and by folder. */
export type Tree = { path: string; branch: string; base: string; repository?: string; checkout?: string; chosen?: true }

export type NodeState = {
  proposals?: Proposal[]
  id: string
  status: NodeStatus
  /** Why a due step has not started. With `why: paused` the node has nothing at work: its `status` is `waiting`, and no person is asked about it. */
  held?: Held
  /** Times the node was started, loops included. The first is 1. */
  visit: number
  attempts: Attempt[]
  output?: Json
  error?: NodeError
  request?: HumanRequest
  /** A `wait` node with `for`: what has to arrive, and by when the run goes on without it. */
  awaits?: Awaits
  /** `chat` nodes: one conversation, or one per item. */
  chat?: ChatState[]
  /** Runs started by a `flow` node, one per item with for_each. */
  children: string[]
  items?: { total: number; done: number; failed: number; skipped?: number }
  worktree?: Tree
  artifacts?: Artifact[]
  /** The writes of an `http` or `tool` node that left, in any visit, by item: what `retry` may send again. */
  sent?: { index?: number; ok: boolean }[]
  failed?: { index: number; error: NodeError; name?: string }[]
  model?: string
  /** `independent_of` accepted another model of the same maker. */
  independence?: "model"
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
  /** A person was forgotten: what this run read, wrote and answered is gone. */
  forgotten?: true
  /** `one_at_a_time` of the flow, with the value of this run. */
  queue?: { key: string; else: "wait" | "skip" }
  /** Queued for a place under `max_runs`. */
  held?: Held
  /** Queued behind this run, which has the same value. */
  waits_for?: string
  outputs?: Json
  /** On a succeeded run that a condition stopped: the last node that ran and the edges not taken. */
  note?: string
  error?: NodeError & { node?: string }
  parent?: { run: string; node: string; index?: number }
  /** The person who started it, where that is known. */
  by?: string
  trigger: "manual" | "schedule" | "parent" | "agent" | "flow" | "git" | "files" | "webhook" | "poll" | "occurrence" | "record"
  /** The run whose end or whose writing started this one, and how close the chain is to its end. `root` is the run the chain began with, `records` those it was started for. */
  cause?: { run: string; depth: number; root?: string; records?: string[] }
  pause?: { reason: "owner" | "budget" | "provider"; message?: string; /** With `provider`: the suspended ones it waits for. */ providers?: string[] }
  nodes: Record<string, NodeState>
  edges: Record<string, { status: EdgeStatus; loops: number }>
  usage: Usage
  /** What the runs it called had used when they ended. Not in `usage`. */
  called?: Usage
  created_at: string
  /** The start of the current execution: a retry resets it, and timeouts count from it. */
  started_at?: string
  /** Set by a retry: the first start. Elapsed times shown to a person count from `first_started_at ?? started_at`. */
  first_started_at?: string
  ended_at?: string
  seq: number
}

export type FlowEvent = { seq: number; ts: string; type: string; data: Record<string, unknown>; prev: string; hash: string }

// ---- owner gestures: files in .flows/inbox/, applied by the process that holds .flows/.lock ----------------
export type Gesture =
  | { type: "start"; flow: string; inputs: Record<string, Json>; run?: string; title?: string; trigger?: "manual" | "agent" | "webhook"; /** The id of the person, here and below. */ by?: string }
  | { type: "decide"; run: string; node: string; index?: number; visit?: number; choice: string; note?: string; fields?: Record<string, Json>; by?: string; /** `since` of the question that was read. When it asks something else by now, the answer is refused. */ since?: string; /** Also every other item of the node that asks the same. */ all?: boolean; /** The rule of rules.yaml that answered. Only the host sets it: the inbox refuses it. */ rule?: string; /** The paired phone the answer came from. It is refused when it has waited. */ phone?: PhoneRef }
  | { type: "cancel"; run: string; note?: string; by?: string }
  | { type: "pause"; run: string; by?: string }
  | { type: "resume"; run: string; by?: string }
  /** Restart a finished or failed run from `node`; upstream outputs are kept. */
  | { type: "retry"; run: string; node?: string; /** Run every item of a fan-out again, not only those that did not succeed. */ all?: boolean; /** Yes, send the writes again that the run already sent. */ resend?: boolean; /** Take the answer of a read-only agent that was refused since files changed while it ran, instead of asking again. */ accept?: boolean; by?: string }
  /** A message of the person in the conversation of a `chat` node. */
  | { type: "say"; run: string; node: string; index?: number; text: string; by?: string }
  /** Rows from a file, made or matched by `key`. `delimiter` is set for CSV, whose values are text. */
  | { type: "import"; kind: string; rows: { row: number; values: Record<string, Json> }[]; key?: string; skip_invalid?: boolean; delimiter?: string; by?: string }
  /** `records forget`: the record, its history, and the runs that hold it. */
  | { type: "forget"; id: string; /** The hash of the plan that was shown. */ plan?: string; /** Remove evaluation cases that hold the person. */ cases?: boolean; /** Cancel the runs going that hold it, first. */ cancel?: boolean; /** Forget the records that link to it too. */ linked?: boolean }
  /** `records merge`: `gone` goes into `keep`. `plan` is the hash of the plan that was shown. */
  | { type: "merge"; keep: string; gone: string; plan: string }
  /** `records duplicates --ignore`: the two are not the same. Asked about again when either changes. */
  | { type: "distinct"; a: string; b: string }
  /** A real run kept as an evaluation case. `omit` names inputs and nodes to leave out. */
  | { type: "eval_add"; run: string; node: string; eval?: string; omit?: string[] }
  /** The file of a kind of record, as a person saved it. `base` is the hash they opened; without it the kind is new. `moves`: what a status or field of the records becomes. */
  | { type: "kind"; kind: string; source: string; base?: string; moves?: { statuses?: Record<string, string>; fields?: Record<string, string> } }
  /** A person's change to a record. `base` is the hash they saw; a `note` with `text` needs none. */
  | { type: "record"; action: "create" | "update" | "delete" | "note"; text?: string; kind: string; id?: string; title?: string; status?: string; fields?: Record<string, Json>; body?: string; base?: string; by?: string }
