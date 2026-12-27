// What an opencode session has used. opencode gives running totals per session, a session of a subagent among them.
import type { Usage } from "../types.ts"

type Total = Required<Usage>
const NOTHING: Total = { input_tokens: 0, output_tokens: 0, cost_usd: 0 }

/** A line of the log that the page reads: known after each step of the agent, long before the attempt ends. */
export const usageLine = (u: Total): string => `usage ${u.input_tokens} ${u.output_tokens} ${u.cost_usd}`

export const totalOf = ({ cost, tokens: t }: any): Total => ({
  input_tokens: (t?.input ?? 0) + (t?.cache?.read ?? 0) + (t?.cache?.write ?? 0),
  output_tokens: (t?.output ?? 0) + (t?.reasoning ?? 0), cost_usd: cost ?? 0,
})

/** What the session and its subagents used since `before`: opencode gives the total of each session. */
export class Meter {
  private sessions = new Map<string, Total>()
  private before: Total
  /** A continued session starts from what it used before. */
  constructor(session?: string, before: Total = NOTHING) {
    this.before = before
    if (session) this.sessions.set(session, before)
  }
  set(session: string, total: Total): Total { this.sessions.set(session, total); return this.now() }
  now(): Total {
    const sum = (key: keyof Total) => Math.max(0, [...this.sessions.values()].reduce((all, one) => all + one[key], 0) - this.before[key])
    return this.sessions.size ? { input_tokens: sum("input_tokens"), output_tokens: sum("output_tokens"), cost_usd: sum("cost_usd") } : NOTHING
  }
}
