// The results of an evaluation, in words and by cell. Pure.
import type { EvalCell, EvalPayload, EvalResult } from "../../../../../src/flow/web/contract.ts"
import { moneyText } from "../../data/format.ts"
import { plural } from "../../model/format.ts"

export const cellId = (cell: { model: string; prompt: string }): string => `${cell.model}\n${cell.prompt}`

/** `current` is how a result names the prompt the step has of its own. */
export const promptName = (prompt: string): string => (!prompt || prompt === "current" ? "Its own" : prompt)

/** What varied names a cell: the model, the prompt, or both. */
export function cellName(cell: { model: string; prompt: string }, cells: { model: string; prompt: string }[]): string {
  const several = (key: "model" | "prompt") => new Set(cells.map((c) => c[key])).size > 1
  if (several("model") && several("prompt")) return `${cell.model}, ${promptName(cell.prompt)}`
  return several("prompt") ? promptName(cell.prompt) : cell.model
}

/** Dollars, with what is not known said beside them: a call without a price is not free. */
export function costText(cost: number, unpriced: number): string {
  const known = cost > 0 && cost < 0.01 ? "under $0.01" : moneyText(cost, "USD")
  if (!unpriced) return known
  return cost ? `${known}, ${plural(unpriced, "call")} not priced` : "Not known"
}

export const passedText = (passed: number, ran: number, errors = 0): string => `${passed} of ${ran}${errors ? `, ${errors} did not run` : ""}`

export function cellTime(cell: EvalCell): string {
  const ran = cell.passed + cell.failed + cell.errors
  return ran ? `${(cell.ms / ran / 1000).toFixed(1)}s` : "None"
}

/** The attempts of one case in one cell, a failed one first: that is the one to look at. */
export const attemptsOf = (result: EvalResult, name: string, cell: { model: string; prompt: string }) =>
  result.attempts.filter((a) => a.case === name && a.model === cell.model && a.prompt === cell.prompt)
    .sort((a, b) => Number(a.status === "passed") - Number(b.status === "passed") || a.n - b.n)

export const caseInputs = (payload: EvalPayload, name: string) => payload.cases?.find((c) => c.name === name)?.inputs

const share = (score?: string): number | undefined => {
  const [, passed, ran] = /^(\d+) of (\d+)/.exec(score ?? "") ?? []
  return Number(ran) ? Number(passed) / Number(ran) : undefined
}

/** Whether a case did better than before. Only what is comparable, and ran both times, is judged. */
export function changeOf(row: { before?: string; after?: string; comparable: boolean }): "better" | "worse" | "same" | "none" {
  const [was, is] = [share(row.before), share(row.after)]
  if (!row.comparable || was === undefined || is === undefined) return "none"
  return is > was ? "better" : is < was ? "worse" : "same"
}

export const reasonText = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`
