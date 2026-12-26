// The polls that keep failing, for `openflow needs` and the page.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { PollProblem } from "../../web/contract.ts"

export const FAILURES_SAID = 3

export function pollProblems(root: string): PollProblem[] {
  try {
    const state = JSON.parse(readFileSync(join(root, ".flows", "state", "polls.json"), "utf8")) as { polls: Record<string, { flow: string; connection: string; failures?: number; failing_since?: string; error?: string }> }
    return Object.values(state.polls).flatMap((one) => ((one.failures ?? 0) >= FAILURES_SAID
      ? [{ flow: one.flow, connection: one.connection, failures: one.failures!, since: one.failing_since ?? "", message: one.error ?? "" }] : []))
  } catch {
    return []
  }
}
