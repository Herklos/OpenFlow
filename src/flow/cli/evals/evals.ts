// `openflow eval`: is a new prompt or a cheaper model as good? Nothing is asked of a model before a person agreed.
import { isAbsolute, join, relative, resolve } from "node:path"
import { catalogOf } from "../../catalog/cache.ts"
import { addCase, type AddOptions } from "../../evals/add.ts"
import { fromCommit } from "../../evals/commit/draft.ts"
import { prove } from "../../evals/commit/prove.ts"
import { listEvals } from "../../evals/file.ts"
import { EvalError, loadEval, planEval, type Plan } from "../../evals/plan.ts"
import { compareResults } from "../../evals/compare.ts"
import { claimEval, EvalBusy } from "../../evals/progress.ts"
import { listResults, readResult, resultDir, resultFiles, summarize } from "../../evals/results.ts"
import { runEval } from "../../evals/run.ts"
import { CliError, findRun, oneLine, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { confirm, hasTerminal } from "../packs/show.ts"
import { price, printComparison, printPlan, printResult } from "./print.ts"

const list = (text: string | undefined) => text?.split(",").map((t) => t.trim()).filter(Boolean)

function number(text: string | undefined, flag: string, min: number): number | undefined {
  if (text === undefined) return
  const value = Number(text)
  if (!Number.isFinite(value) || value < min) throw new CliError(`${flag} takes a number, at least ${min}, got ${text}`)
  return value
}

function listAll(context: Context, root: string, json: boolean): number {
  const rows = listEvals(root).map((name) => {
    const last = listResults(root, name).at(-1)
    try {
      const { file } = loadEval(root, name)
      return { name, flow: file.flow, node: file.node, cases: file.cases.length, last: last && { at: last.at, ...totals(last) } }
    } catch (e) {
      return { name, problem: (e as Error).message }
    }
  })
  if (json) context.out(JSON.stringify({ evals: rows }, null, 2))
  else if (!rows.length) context.out("no evaluations in .flows/evals/: openflow eval add <run> <node> writes one from a run")
  else for (const row of rows) {
    if ("problem" in row) { context.out(`${row.name}  ${oneLine(row.problem!)}`); continue }
    const last = row.last ? `last ${row.last.at.slice(0, 10)}: ${row.last.passed} of ${row.last.ran} passed` : "never run"
    context.out(`${row.name}  ${row.flow}${row.node ? ` / ${row.node}` : ""}  ${row.cases} cases  ${last}`)
  }
  return 0
}

function totals(result: Parameters<typeof summarize>[0]) {
  const { cells } = summarize(result)
  return { passed: cells.reduce((s, c) => s + c.passed, 0), ran: cells.reduce((s, c) => s + c.passed + c.failed, 0) }
}

function add(context: Context, root: string, args: string[], into: string | undefined, json: boolean, options: AddOptions): number {
  if (args.length !== 2) throw new CliError("usage: openflow eval add <run> <node> [--eval name]")
  const added = addCase(root, findRun(root, args[0]!), args[1]!, into, options)
  if (json) context.out(JSON.stringify(added, null, 2))
  else {
    context.out(`${added.created ? "wrote" : "added to"} ${added.file}: case "${added.case}"`)
    context.out(added.verified
      ? `its checks hold what a person corrected: ${added.corrected.join(", ")}`
      : "nobody corrected this answer: its checks only repeat what the model said, so read and edit them")
    context.out(`it holds the inputs ${added.inputs.join(", ") || "(none)"} and the answers of ${added.nodes.join(", ") || "no other node"}${added.left_out.length ? `; left out: ${added.left_out.join(", ")}` : ""}`)
    context.out("this file goes into git with the inputs of a real run: remove names and other personal data before you commit it")
    context.out(`next: openflow eval ${added.name} --dry-run`)
  }
  return 0
}

function draft(context: Context, root: string, args: string[], into: string | undefined, check: string | undefined, json: boolean): number {
  if (args.length !== 1) throw new CliError('usage: openflow eval from-commit <commit> [--eval name] [--check "<command>"]')
  const made = fromCommit(root, args[0]!, { into, check })
  if (json) context.out(JSON.stringify(made, null, 2))
  else {
    context.out(`${made.created ? "wrote" : "added to"} ${made.file}: case "${made.case}"`)
    context.out(`it starts from ${made.at.slice(0, 10)}, without ${made.tests.join(", ")}`)
    context.out(`it passes when \`${made.run}\` does, with those files taken from ${made.from.slice(0, 10)}`)
    context.out("rewrite inputs.task as a goal: it is the commit message, which may say how the work was done")
    context.out(`next: openflow eval ${made.name} --dry-run`)
  }
  return 0
}

function compare(context: Context, root: string, args: string[], json: boolean): number {
  const usage = "usage: openflow eval compare <name> | <earlier result> <later result>"
  if (args.length < 1 || args.length > 2) throw new CliError(usage)
  const read = (ref: string) => {
    const path = isAbsolute(ref) || ref.includes("/") ? resolve(context.cwd, ref) : join(resultDir(root), ref.endsWith(".json") ? ref : `${ref}.json`)
    const result = readResult(path)
    if (!result) throw new CliError(`no result at ${ref}: they are in .flows/evals/results/`)
    return result
  }
  let pair
  if (args.length === 2) pair = [read(args[0]!), read(args[1]!)]
  else {
    const files = resultFiles(root, args[0])
    if (files.length < 2) throw new CliError(`${args[0]} has ${files.length} result${files.length === 1 ? "" : "s"}: run openflow eval ${args[0]} until there are two`)
    pair = files.slice(-2).map(read)
  }
  const [before, after] = pair as [NonNullable<ReturnType<typeof readResult>>, NonNullable<ReturnType<typeof readResult>>]
  const comparison = compareResults(before, after)
  if (json) context.out(JSON.stringify({ before: before.at, after: after.at, ...comparison }, null, 2))
  else printComparison(context, before, after, comparison)
  return 0
}

async function prepare(root: string, name: string, args: ReturnType<typeof parse>): Promise<Plan> {
  const config = projectConfig(root)
  // opencode is asked what its models cost; no model is called.
  const catalog = Object.values(config.providers).some((p) => p.type === "opencode") ? await catalogOf(root, config, { maxAgeMs: 24 * 3_600_000 }) : undefined
  const repeat = number(args.text("repeat"), "--repeat", 1)
  return planEval(root, name, { models: list(args.text("models")), prompts: list(args.text("prompts")), repeat: repeat && Math.floor(repeat), catalog })
}

export const evaluate: Command = async (context, argv) => {
  const args = parse(argv, { models: "string", prompts: "string", repeat: "string", "max-cost": "string", yes: "boolean", "dry-run": "boolean", json: "boolean", eval: "string", check: "string", omit: "list", keep: "list" }, 0, 3, USAGE.eval)
  const root = projectRoot(context.cwd)
  const [name, ...rest] = args.args
  const json = args.flag("json")
  try {
    if (name === undefined) return listAll(context, root, json)
    if (name === "add") return add(context, root, rest, args.text("eval"), json, { omit: args.list("omit"), keep: args.list("keep") })
    if (name === "from-commit") return draft(context, root, rest, args.text("eval"), args.text("check"), json)
    if (name === "compare") return compare(context, root, rest, json)
    if (rest.length) throw new CliError(`usage: openflow ${USAGE.eval}`)
    const maxCost = number(args.text("max-cost"), "--max-cost", 0)
    const plan = await prepare(root, name, args)
    const shown = { total: plan.total, calls: plan.calls, judges: [...plan.judges.values()], notes: plan.notes, max_cost: maxCost }
    if (!json) printPlan(context, plan, maxCost)
    // The cases are shown to be worth asking about before anyone is asked to pay.
    await prove(plan)
    if (args.flag("dry-run")) {
      if (json) context.out(JSON.stringify({ plan: shown }, null, 2))
      return 0
    }
    const yes = args.flag("yes")
    if (!yes && (json || !hasTerminal())) {
      if (json) context.out(JSON.stringify({ plan: shown }, null, 2))
      context.err("openflow: nothing was asked of a model: read the plan, then add --yes")
      return 1
    }
    if (!(await confirm(context, `Make these ${plan.total.calls} calls?`, yes))) return 1
    const claim = claimEval(root, { name, by: "terminal", total: plan.repeat * plan.file.cases.length * plan.combos.length, max_cost_usd: maxCost })
    let stopped: string | undefined = "it failed"
    const { result, path } = await runEval(plan, {
      maxCost,
      allowUnpriced: !yes,
      onSpent: (t) => claim.update({ calls: t.calls, spent_usd: t.cost_usd, unpriced_calls: t.unpriced_calls }),
      onAttempt: (a, done, of, path) => {
        claim.update({ done, result: path })
        if (!json) context.out(`  ${done}/${of}  ${a.status === "passed" ? "ok   " : a.status === "failed" ? "FAIL " : "error"}  ${oneLine(a.case, 50)}  ${a.model} / ${a.prompt}  ${price(a.cost_usd, a.unpriced_calls, a.calls)}`)
      },
    }).then((done) => { stopped = done.result.stopped; return done }).finally(() => claim.finish(stopped))
    const file = relative(root, path)
    if (json) context.out(JSON.stringify({ file, result, summary: summarize(result) }, null, 2))
    else printResult(context, result, file)
    return !result.stopped && result.attempts.every((a) => a.status === "passed") ? 0 : 1
  } catch (e) {
    throw e instanceof EvalError || e instanceof EvalBusy ? new CliError(e.message) : e
  }
}
