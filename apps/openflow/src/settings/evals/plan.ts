// What a start would cost and what it still needs from the person. Pure.
import type { EvalPlanPayload, EvalProgress } from "../../../../../src/flow/web/contract.ts"
import { plural } from "../../model/format.ts"
import { parseCap } from "../spending.ts"
import { costText } from "./evals.ts"

export type Choices = { models: string; prompts: string; repeat: string }
export type Picked = { models?: string[]; prompts?: string[]; repeat?: number }

const names = (text: string): string[] => [...new Set(text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))]

/** Only what differs from the file is sent, so an empty field means what the file says. */
export function pickedOf(now: Choices, file: Choices): Picked {
  const list = (key: "models" | "prompts") => {
    const [is, was] = [names(now[key]), names(file[key])]
    return is.length && is.join() !== was.join() ? { [key]: is } : {}
  }
  const repeat = now.repeat.trim()
  return { ...list("models"), ...list("prompts"), ...(repeat && repeat !== file.repeat ? { repeat: Number(repeat) } : {}) }
}

export const planText = (plan: EvalPlanPayload): string => {
  const { calls, cost_usd, unpriced_calls } = plan.total
  const cost = unpriced_calls === calls ? "cost not known" : `about ${costText(cost_usd, unpriced_calls)}`
  return `${plural(plan.case_runs, "answer")} to get, ${plural(calls, "call")}, ${cost}.`
}

/** Why it cannot start yet, or the limit agreed to. */
export function agreed(plan: EvalPlanPayload | undefined, limit: string, unpriced: boolean): { limit?: number; why?: string } {
  if (!plan) return { why: "Working out the cost." }
  const amount = parseCap(limit)
  if (!amount) return { why: "Enter the most it may spend." }
  if (plan.total.unpriced_calls && !unpriced) return { why: "Some calls have no known price: allow them, or choose other models." }
  return { limit: amount }
}

export function progressText(p: EvalProgress): string {
  const limit = p.max_cost_usd === undefined ? "" : `, of at most ${costText(p.max_cost_usd, 0)}`
  return `${p.done} of ${plural(p.total, "answer")} done. Spent: ${p.calls ? costText(p.spent_usd, p.unpriced_calls).replace(/^Not/, "not") : "nothing yet"}${limit}.`
}
