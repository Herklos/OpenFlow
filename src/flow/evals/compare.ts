// The difference between two results of an evaluation. Pure: the page uses it too.
import type { EvalAttempt, EvalResult } from "./types.ts"

export type Comparison = {
  /** Why the two cannot be held against each other at all, or what else differs. */
  notes: string[]
  rows: { case: string; model: string; prompt: string; before?: string; after?: string; comparable: boolean; why?: string }[]
}

const score = (attempts: EvalAttempt[]) => {
  if (!attempts.length) return
  const ran = attempts.filter((a) => a.status !== "error").length
  const passed = attempts.filter((a) => a.status === "passed").length
  return ran ? `${passed} of ${ran}${ran < attempts.length ? `, ${attempts.length - ran} did not run` : ""}` : "did not run"
}

export function compareResults(before: EvalResult, after: EvalResult): Comparison {
  const notes: string[] = []
  if (before.name !== after.name) notes.push(`these are results of two different evaluations, ${before.name} and ${after.name}`)
  const flowChanged = before.hashes.flow !== after.hashes.flow
  if (flowChanged) notes.push("the flow changed between the two, so no case is comparable")
  for (const prompt of after.prompts) {
    const was = before.hashes.prompts[prompt]
    if (was && was !== after.hashes.prompts[prompt]) notes.push(`the text of the prompt "${prompt}" changed: a difference may come from it`)
  }
  const judges = (r: EvalResult) => r.judges.map((j) => j.model).sort().join(", ")
  if (judges(before) !== judges(after)) notes.push(`the judge changed (${judges(before) || "none"}, now ${judges(after) || "none"}): judged checks may differ for that alone`)
  const key = (a: EvalAttempt) => JSON.stringify([a.case, a.model, a.prompt])
  const keys = [...new Set([...after.attempts, ...before.attempts].map(key))]
  const rows = keys.map((k) => {
    const [name, model, prompt] = JSON.parse(k) as [string, string, string]
    const was = before.attempts.filter((a) => key(a) === k)
    const is = after.attempts.filter((a) => key(a) === k)
    const changed = was.length && is.length && before.hashes.cases[name] !== after.hashes.cases[name]
    const why = !was.length ? "only in the later result" : !is.length ? "only in the earlier result" : changed ? "the case changed" : flowChanged ? "the flow changed" : undefined
    return { case: name, model, prompt, before: score(was), after: score(is), comparable: why === undefined, ...(why ? { why } : {}) }
  })
  return { notes, rows }
}
