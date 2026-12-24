import type { Artifact, Json, NodeError, Usage } from "../../types.ts"

export type Outcome = {
  status: "succeeded" | "failed"
  output?: Json
  error?: NodeError
  session?: string
  model?: string
  usage?: Usage
  exit_code?: number
  /** A `chat` turn: what the agent said, and the output it wrote to end the conversation. */
  reply?: string
  draft?: Json
  artifacts?: Artifact[]
  /** The attempt ran out of providers: it waits for one and does not count as a failure. */
  suspended?: boolean
}

export function fail(code: string, message: string, retryable = true): Outcome {
  return { status: "failed", error: { code, message, retryable } }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
