// Results in .flows/evals/results/, the table they make and the difference between two of them.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { evalDir } from "./file.ts"
import type { EvalAttempt, EvalCell, EvalResult, EvalSummary } from "./types.ts"

export const resultDir = (root: string) => join(evalDir(root), "results")
const RESULT = /^(.+)-(\d{8}T\d{6}\d{3}Z)(-\d+)?\.json$/

export function resultFiles(root: string, name?: string): string[] {
  const dir = resultDir(root)
  if (!existsSync(dir)) return []
  const stamp = (file: string) => RESULT.exec(file)!.slice(2).join("")
  return readdirSync(dir).filter((f) => RESULT.test(f) && (name === undefined || RESULT.exec(f)![1] === name)).sort((a, b) => stamp(a).localeCompare(stamp(b)))
}

export function readResult(path: string): EvalResult | undefined {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as EvalResult
    return value?.version === 1 && Array.isArray(value.attempts) ? value : undefined
  } catch { return }
}

/** Oldest first. */
export const listResults = (root: string, name?: string): EvalResult[] => resultFiles(root, name).flatMap((f) => readResult(join(resultDir(root), f)) ?? [])

/** Writes anew, or over the file of an earlier call for the same evaluation. */
export function saveResult(root: string, result: EvalResult, path: string): string {
  const dir = resultDir(root)
  mkdirSync(dir, { recursive: true })
  let to = path
  for (let i = 0; !to; i++) {
    const file = join(dir, `${result.name}-${result.at.replace(/[-:.]/g, "")}${i ? `-${i}` : ""}.json`)
    if (!existsSync(file)) to = file
  }
  writeFileSync(`${to}.tmp`, JSON.stringify(result, null, 2))
  renameSync(`${to}.tmp`, to)
  return to
}

export const resultName = (path: string) => basename(path)

function why(attempts: EvalAttempt[]): string | undefined {
  for (const a of attempts) {
    if (a.status === "passed") continue
    if (a.error) return a.error
    const failed = a.checks.find((c) => !c.ok)
    if (failed) return `${failed.check}${failed.why ? ` (${failed.why})` : ""}`
  }
}

export function summarize(result: EvalResult): EvalSummary {
  const keys = result.models.flatMap((model) => result.prompts.map((prompt) => ({ model, prompt })))
  const of = (model: string, prompt: string) => result.attempts.filter((a) => a.model === model && a.prompt === prompt)
  const cells: EvalCell[] = keys.map(({ model, prompt }) => {
    const attempts = of(model, prompt)
    const count = (status: EvalAttempt["status"]) => attempts.filter((a) => a.status === status).length
    const sum = (pick: (a: EvalAttempt) => number) => attempts.reduce((s, a) => s + pick(a), 0)
    const ran = attempts.filter((a) => a.status !== "error")
    return {
      model, prompt, passed: count("passed"), failed: count("failed"), errors: count("error"),
      checks_passed: ran.reduce((s, a) => s + a.checks.filter((c) => c.ok).length, 0), checks: ran.reduce((s, a) => s + a.checks.length, 0),
      cost_usd: sum((a) => a.cost_usd), unpriced_calls: sum((a) => a.unpriced_calls), calls: sum((a) => a.calls), ms: sum((a) => a.ms),
    }
  })
  const cases = [...new Set(result.attempts.map((a) => a.case))].flatMap((name) => {
    const row = keys.map(({ model, prompt }) => {
      const attempts = of(model, prompt).filter((a) => a.case === name)
      return {
        model, prompt, passed: attempts.filter((a) => a.status === "passed").length, ran: attempts.filter((a) => a.status !== "error").length,
        errors: attempts.filter((a) => a.status === "error").length, why: why(attempts),
      }
    })
    const same = row.every((c) => c.passed === c.ran && !c.errors)
    return same ? [] : [{ case: name, cells: row }]
  })
  return { cells, cases }
}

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
