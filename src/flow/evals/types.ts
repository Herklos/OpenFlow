// What an evaluation is made of and what it leaves behind. The web contract re-exports these.
import type { Json } from "../types/json.ts"

/** `run` is a command asked in the folder the agent worked in, after `files` of the commit `from` are put over its work. */
export type RunCheck = { run: string; from?: string; files?: string[]; timeout_ms?: number }
export type EvalCheck = string | { judge: string; ask: string } | RunCheck

export type CheckResult = { check: string; ok: boolean; why?: string }

/** `error`: the case did not run to a result, which says nothing about its checks. */
export type AttemptStatus = "passed" | "failed" | "error"

export type EvalAttempt = {
  case: string
  model: string
  prompt: string
  n: number
  status: AttemptStatus
  checks: CheckResult[]
  error?: string
  /** What the calls with a known price cost, the judge's included. */
  cost_usd: number
  /** Calls whose price is not known: they are not in `cost_usd`. */
  unpriced_calls: number
  calls: number
  ms: number
  output?: Json
}

export type EvalJudge = { name: string; model: string; family?: string }

export type EvalResult = {
  version: 1
  name: string
  flow: string
  node?: string
  at: string
  models: string[]
  prompts: string[]
  repeat: number
  judges: EvalJudge[]
  notes: string[]
  /** `prompts` and `cases` by name; `flow` is the flow without the prompt and the model that were varied. */
  hashes: { flow: string; prompts: Record<string, string>; cases: Record<string, string> }
  attempts: EvalAttempt[]
  /** Why the evaluation ended before everything was done. */
  stopped?: string
  planned: { cases: number; calls: number; cost_usd: number; unpriced_calls: number }
  cost_usd: number
  unpriced_calls: number
  calls: number
}

export type EvalCell = {
  model: string
  prompt: string
  passed: number
  failed: number
  errors: number
  checks_passed: number
  checks: number
  cost_usd: number
  unpriced_calls: number
  calls: number
  ms: number
  /** No other cell is at least as good on both cases passed and cost, and better on one. Unset: beaten, or nothing to compare. */
  front?: boolean
}

/** One case where the cells differ, or that did not pass everywhere. `passed of ran` per cell, in the order of `cells`. */
export type EvalSpread = { case: string; cells: { model: string; prompt: string; passed: number; ran: number; errors: number; why?: string }[] }

export type EvalSummary = { cells: EvalCell[]; cases: EvalSpread[] }

/** Starts an evaluation in the running host. `plan` is the hash of the plan the person saw. */
export type EvalStart = { type: "eval"; name: string; models?: string[]; prompts?: string[]; repeat?: number; max_cost_usd: number; allow_unpriced?: boolean; plan: string }
export type EvalGesture = EvalStart | { type: "eval_stop"; name: string }

/** The latest evaluation of a name that was started. `done` and `total` count case runs. */
export type EvalProgress = {
  name: string
  running: boolean
  by: "page" | "terminal"
  done: number
  total: number
  calls: number
  /** Of the calls with a known price. */
  spent_usd: number
  unpriced_calls: number
  max_cost_usd?: number
  started_at: string
  ended_at?: string
  /** Why it ended before everything was done. */
  stopped?: string
}

/** What `eval add` did, or would do. */
export type Added = {
  name: string; file: string; case: string; created: boolean; corrected: string[]; verified: boolean
  /** What the case holds: its inputs and the nodes whose answers it gives. `left_out` is what it does not. */
  inputs: string[]; nodes: string[]; left_out: string[]
}

export type CaseHeld = { inputs: Record<string, Json>; nodes?: Record<string, Json>; checks: EvalCheck[]; expected?: Record<string, Json> }

/** GET /api/flow/runs/:run/case/:node?eval=&omit=a,b : the case that the gesture `eval_add` would write. `evals` are those about the same step. */
export type CaseDraftPayload = Added & { holds: CaseHeld; evals: string[] }
