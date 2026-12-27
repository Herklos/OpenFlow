// What the page reads about evaluations. Starting one is a gesture: see hosted.ts.
import { validFlows } from "../testing/index.ts"
import { HttpError, ok, type Reply } from "../web/http.ts"
import type { EvalPayload, EvalsPayload } from "../web/contract.ts"
import type { RunState } from "../types.ts"
import { draftCase } from "./add.ts"
import type { CaseDraftPayload } from "./types.ts"
import { EVAL_NAME, listEvals, readEvalFile } from "./file.ts"
import { MODEL_NAME, PROMPT_FILE } from "./gesture.ts"
import { EvalError } from "./plan.ts"
import { previewEval } from "./preview.ts"
import { readProgress } from "./progress.ts"
import { listResults, summarize } from "./results.ts"

export function evalsPayload(root: string): EvalsPayload {
  const flows = validFlows(root)
  return {
    evals: listEvals(root).map((name) => {
      const read = readEvalFile(root, name, flows)!
      const results = listResults(root, name)
      const last = results.at(-1)
      const file = read.file
      return {
        name, problems: read.problems, results: results.length,
        ...(file ? { flow: file.flow, node: file.node, cases: file.cases.length } : {}),
        ...(last ? { last: { at: last.at, stopped: last.stopped, ...summarize(last) } } : {}),
      }
    }),
  }
}

export async function evalPlanReply(root: string, name: string, query: URLSearchParams): Promise<Reply> {
  if (!EVAL_NAME.test(name) || !readEvalFile(root, name, validFlows(root))) throw new HttpError(404, "unknown_eval", "There is no such evaluation.")
  const list = (key: string, pattern: RegExp) => {
    const items = query.get(key)?.split(",").map((s) => s.trim()).filter(Boolean)
    if (items?.some((s) => !pattern.test(s))) throw new HttpError(400, "invalid_query", `${key} is a list of names, separated by commas.`)
    return items?.length ? [...new Set(items)] : undefined
  }
  const repeat = query.get("repeat") ? Number(query.get("repeat")) : undefined
  if (repeat !== undefined && !(Number.isSafeInteger(repeat) && repeat >= 1 && repeat <= 100)) throw new HttpError(400, "invalid_query", "repeat is a whole number from 1 to 100.")
  try {
    return ok(await previewEval(root, name, { models: list("models", MODEL_NAME), prompts: list("prompts", PROMPT_FILE), repeat }))
  } catch (e) {
    if (e instanceof EvalError) throw new HttpError(422, "invalid_eval", e.message)
    throw e
  }
}

export function caseReply(root: string, run: RunState, node: string, query: URLSearchParams): Reply {
  const omit = query.get("omit")?.split(",").filter(Boolean)
  try {
    const { text, ...draft } = draftCase(root, run, node, query.get("eval") || undefined, { omit })
    const flows = validFlows(root)
    const evals = listEvals(root).filter((name) => { const file = readEvalFile(root, name, flows)?.file; return file?.flow === run.flow && file.node === node })
    return ok({ ...draft, evals } satisfies CaseDraftPayload)
  } catch (e) {
    if (e instanceof EvalError) throw new HttpError(422, "invalid_eval", e.message)
    throw e
  }
}

export function evalReply(root: string, name: string): Reply {
  const read = EVAL_NAME.test(name) ? readEvalFile(root, name, validFlows(root)) : undefined
  if (!read) throw new HttpError(404, "unknown_eval", "There is no such evaluation.")
  const file = read.file
  const payload: EvalPayload = {
    name, problems: read.problems, progress: readProgress(root, name),
    ...(file ? {
      flow: file.flow, node: file.node, models: file.models, prompts: file.prompts, repeat: file.repeat,
      cases: file.cases.map((c) => ({ name: c.name, inputs: c.inputs, checks: c.checks, expected: c.expected, hash: c.hash })),
    } : {}),
    results: listResults(root, name).reverse().slice(0, 20).map((result) => ({ result, summary: summarize(result) })),
  }
  return ok(payload)
}
