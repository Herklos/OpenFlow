// What an opencode session has used. opencode gives running totals per session, a session of a subagent among them.
import type { Usage } from "../types.ts"

type Total = Required<Omit<Usage, "estimated_usd">>
/** `cached`: the part of `input` the provider has cached by now. */
type Cut = { input: number; output: number; cached?: number }
/** Tokens a second a large model writes, reasoning among them: 58 were measured over five minutes (docs/REAL-MODELS.md). */
const SPEED = 60
/** How long our plugin keeps a request back after a step: a cap that the step has passed stops the agent before it leaves. */
export const HOLD_MS = 50
const NOTHING: Total = { input_tokens: 0, output_tokens: 0, cost_usd: 0 }

/** A line of the log that the page reads: known after each step of the agent, long before the attempt ends. */
export const usageLine = (u: Total): string => `usage ${u.input_tokens} ${u.output_tokens} ${u.cost_usd}`

export const totalOf = ({ cost, tokens: t }: any): Total & { cached: number } => ({
  cached: (t?.cache?.read ?? 0) + (t?.cache?.write ?? 0),
  input_tokens: (t?.input ?? 0) + (t?.cache?.read ?? 0) + (t?.cache?.write ?? 0),
  output_tokens: (t?.output ?? 0) + (t?.reasoning ?? 0), cost_usd: cost ?? 0,
})

/** What the session and its subagents used since `before`: opencode gives the total of each session. */
export class Meter {
  private sessions = new Map<string, Total>()
  private before: Total
  private open = new Map<string, { since: number; until?: number }>()
  private lastInput = new Map<string, number>()
  private steps = new Map<string, number>()
  private cached = new Map<string, number>()
  private held: number
  /** A continued session starts from what it used before. `held`: how long a request that follows a step is kept back. */
  constructor(session?: string, before: Total & { cached?: number } = NOTHING, held = 0) {
    this.before = before
    this.held = held
    if (session) this.sessions.set(session, before)
    if (session) this.cached.set(session, before.cached ?? 0)
  }
  set(session: string, total: Total & { cached?: number }): Total {
    const step = total.input_tokens - (this.sessions.get(session)?.input_tokens ?? 0)
    if (step > 0) {
      this.lastInput.set(session, step)
      this.steps.set(session, (this.steps.get(session) ?? 0) + 1)
      this.cached.set(session, total.cached ?? 0)
    }
    this.sessions.set(session, total)
    return this.now()
  }
  /**
   * Follows the requests to the model. opencode says nothing when one goes out: that is when the session starts, and
   * when a step that called tools ends. What a request used is said at the end of its step, after its tools.
   */
  see(session: string, type: string, data: { finish?: string; at?: number }): void {
    const known = this.open.get(session)
    if (type === "session.execution.started" || (type === "session.step.ended" && data.finish === "tool-calls")) this.open.set(session, { since: Date.now() })
    else if (type === "session.step.started") { if (!known) this.open.set(session, { since: Date.now() }) }
    else if (type === "session.step.streamed") { if (known) known.until = Date.now() }
    else if (type === "session.retry.scheduled") this.open.set(session, { since: data.at ?? Date.now() })
    else if (/^session\.(step\.(ended|failed)|execution\.(succeeded|failed|interrupted))$/.test(type)) this.open.delete(session)
  }
  /** What the requests now out have used at a guess. `first`: the input of one with nothing before it. */
  cut(first: number): Cut | undefined {
    const cut = { input: 0, output: 0 }
    let cached = 0
    for (const [session, { since, until = Date.now() }] of this.open) {
      // It waits for its next try: nothing is out.
      if (since > until) continue
      // Our plugin still has it.
      if (this.steps.has(session) && until - since < this.held) continue
      cut.input += this.lastInput.get(session) ?? first
      // A request puts its input in the cache for the next one. A provider that has cached nothing after two steps has no cache.
      if (this.cached.get(session) || this.steps.get(session) === 1) cached += this.lastInput.get(session) ?? 0
      cut.output += Math.round((until - since) / 1000 * SPEED)
    }
    return cut.input ? { ...cut, ...(cached ? { cached } : {}) } : undefined
  }
  now(): Total {
    const sum = (key: keyof Total) => Math.max(0, [...this.sessions.values()].reduce((all, one) => all + one[key], 0) - this.before[key])
    return this.sessions.size ? { input_tokens: sum("input_tokens"), output_tokens: sum("output_tokens"), cost_usd: sum("cost_usd") } : NOTHING
  }
}
