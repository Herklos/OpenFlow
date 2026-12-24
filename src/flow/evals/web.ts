// What the page reads about evaluations. Nothing here starts one: that costs money and is asked in the terminal.
import { validFlows } from "../testing/index.ts"
import { HttpError, ok, type Reply } from "../web/http.ts"
import type { EvalPayload, EvalsPayload } from "../web/contract.ts"
import { EVAL_NAME, listEvals, readEvalFile } from "./file.ts"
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

export function evalReply(root: string, name: string): Reply {
  const read = EVAL_NAME.test(name) ? readEvalFile(root, name, validFlows(root)) : undefined
  if (!read) throw new HttpError(404, "unknown_eval", "There is no such evaluation.")
  const file = read.file
  const payload: EvalPayload = {
    name, problems: read.problems,
    ...(file ? {
      flow: file.flow, node: file.node, models: file.models, prompts: file.prompts, repeat: file.repeat,
      cases: file.cases.map((c) => ({ name: c.name, inputs: c.inputs, checks: c.checks, expected: c.expected, hash: c.hash })),
    } : {}),
    results: listResults(root, name).reverse().slice(0, 20).map((result) => ({ result, summary: summarize(result) })),
  }
  return ok(payload)
}
