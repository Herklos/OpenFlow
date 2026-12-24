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

// ---- owner gestures: files in .flows/inbox/, applied by the process that holds .flows/.lock ----------------
export type Gesture =
  | { type: "start"; flow: string; inputs: Record<string, Json>; run?: string; title?: string; trigger?: "manual" | "agent" | "webhook" }
  | { type: "decide"; run: string; node: string; index?: number; visit?: number; choice: string; note?: string; fields?: Record<string, Json>; by?: string }
  | { type: "cancel"; run: string; note?: string }
  | { type: "pause"; run: string }
  | { type: "resume"; run: string }
  /** Restart a finished or failed run from `node`; upstream outputs are kept. */
  | { type: "retry"; run: string; node?: string; /** Run every item of a fan-out again, not only those that did not succeed. */ all?: boolean; /** Yes, send the writes again that the run already sent. */ resend?: boolean }
  /** Rows from a file, made or matched by `key`. `delimiter` is set for CSV, whose values are text. */
  | { type: "import"; kind: string; rows: { row: number; values: Record<string, Json> }[]; key?: string; skip_invalid?: boolean; delimiter?: string }
  /** A person's change to a record. `base` is the hash they saw; a `note` with `text` needs none. */
  | { type: "record"; action: "create" | "update" | "delete" | "note"; text?: string; kind: string; id?: string; title?: string; status?: string; fields?: Record<string, Json>; body?: string; base?: string }
