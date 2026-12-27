// What an opencode session has used. opencode gives running totals per session, a session of a subagent among them.
import type { Usage } from "../types.ts"

type Total = Required<Omit<Usage, "estimated_usd">>
type Cut = { input: number; output: number }
/** Tokens a second a large model writes, reasoning among them: 58 were measured over five minutes (docs/REAL-MODELS.md). */
const SPEED = 60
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
  private open = new Map<string, number>()
  private lastInput = new Map<string, number>()
  /** A continued session starts from what it used before. */
  constructor(session?: string, before: Total = NOTHING) {
    this.before = before
    if (session) this.sessions.set(session, before)
  }
  set(session: string, total: Total): Total {
    const step = total.input_tokens - (this.sessions.get(session)?.input_tokens ?? 0)
    if (step > 0) this.lastInput.set(session, step)
    this.sessions.set(session, total)
    return this.now()
  }
  /** A request to the model goes out, and ends. */
  begin(session: string): void { this.open.set(session, Date.now()) }
  end(session: string): void { this.open.delete(session) }
  /** What the requests now out have used at a guess. `first`: the input of one with nothing before it. */
  cut(first: number): Cut | undefined {
    if (!this.open.size) return
    const cut = { input: 0, output: 0 }
    for (const [session, since] of this.open) {
      cut.input += this.lastInput.get(session) ?? first
      cut.output += Math.round((Date.now() - since) / 1000 * SPEED)
    }
    return cut
  }
  now(): Total {
    const sum = (key: keyof Total) => Math.max(0, [...this.sessions.values()].reduce((all, one) => all + one[key], 0) - this.before[key])
    return this.sessions.size ? { input_tokens: sum("input_tokens"), output_tokens: sum("output_tokens"), cost_usd: sum("cost_usd") } : NOTHING
  }
}
