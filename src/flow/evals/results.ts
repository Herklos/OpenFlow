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

/** The cells no other beats: none has passed as large a part of its cases for as little a case, and more or cheaper. */
function markFront(cells: EvalCell[]) {
  const scored = cells.flatMap((cell) => {
    const runs = cell.passed + cell.failed + cell.errors
    // With a call of unknown price the cost says nothing.
    return runs && !cell.unpriced_calls ? [{ cell, passed: cell.passed / runs, cost: Math.round((cell.cost_usd / runs) * 1e9) }] : []
  })
  if (scored.length < 2) return
  for (const a of scored) {
    // One that passed nothing is no choice, however little it cost.
    if (a.passed && !scored.some((b) => b.passed >= a.passed && b.cost <= a.cost && (b.passed > a.passed || b.cost < a.cost))) a.cell.front = true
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
  markFront(cells)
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
