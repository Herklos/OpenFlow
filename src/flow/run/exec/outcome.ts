import type { Json, NodeError, Usage } from "../../types.ts"

export type Outcome = {
  status: "succeeded" | "failed"
  output?: Json
  error?: NodeError
  session?: string
  model?: string
  usage?: Usage
  exit_code?: number
}

export function fail(code: string, message: string, retryable = true): Outcome {
  return { status: "failed", error: { code, message, retryable } }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
