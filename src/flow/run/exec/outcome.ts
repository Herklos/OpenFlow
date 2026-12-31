import type { Artifact, Json, NodeError, Usage } from "../../types.ts"

export type Outcome = {
  status: "succeeded" | "failed"
  output?: Json
  error?: NodeError
  session?: string
  model?: string
  /** `independent_of` accepted another model of the same maker. */
  independence?: "model"
  usage?: Usage
  /** What the run that a `flow` node called has used, and those it called. */
  called?: Usage
  exit_code?: number
  /** A `chat` turn: what the agent said, and the output it wrote to end the conversation. */
  reply?: string
  draft?: Json
  artifacts?: Artifact[]
  /** The attempt ran out of providers: it waits for one and does not count as a failure. */
  suspended?: boolean
  /** With `over_budget`: the last thing the agent did. */
  doing?: string
}

export function fail(code: string, message: string, retryable = true): Outcome {
  return { status: "failed", error: { code, message, retryable } }
}

/** How an attempt ends that a cap stopped. One that ended well first keeps what it made: it is paid for. */
export function overBudget(outcome: Outcome, { why, doing }: { why: string; doing?: string }): Outcome {
  if (outcome.status === "succeeded") return outcome
  const { usage, model, session, independence } = outcome
  return { ...fail("over_budget", why, false), usage, model, session, independence, doing }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
