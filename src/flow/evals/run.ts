// Runs a plan: each case on the real engine, once per model, prompt and repeat, one call at a time.
import { truthy } from "../def/expr-eval.ts"
import { evaluate, references } from "../def/index.ts"
import { runCommand, type Ran } from "./commit/command.ts"
import { prove, runChecks } from "./commit/prove.ts"
import { createProviders } from "../providers/index.ts"
import { runCase } from "../testing/run.ts"
import type { AgentProvider, FlowEvent, FlowsConfig, Json, NodeError, RunState } from "../types.ts"
import type { EvalCase } from "./file.ts"
import { askJudge } from "./judge.ts"
import { Meter, tally, type MeterOptions } from "./meter.ts"
import type { Combo, Plan } from "./plan.ts"
import { saveResult } from "./results.ts"
import type { CheckResult, EvalAttempt, EvalResult, RunCheck } from "./types.ts"
import { agentNodes, workspace, type Workspace } from "./variant.ts"

export type RunOptions = {
  maxCost?: number
  /** A person has seen that some models have no price. */
  allowUnpriced?: boolean
  providers?: (config: FlowsConfig, root: string) => Map<string, AgentProvider>
  env?: NodeJS.ProcessEnv
  onAttempt?: (attempt: EvalAttempt, done: number, of: number, path: string) => void
} & Pick<MeterOptions, "limitName" | "halted" | "signal" | "onSpent">

/** Failures that are the model's answer, not a case that did not run. */
const ANSWERED = new Set(["invalid_output", "max_tool_calls", "wrote_files"])

/** What a failed check looked at, short: `output.category is "bug"`. */
function saw(check: string, scope: Record<string, Json>): string {
  const values = [...new Set(references(check))].slice(0, 3).map((ref) => {
    let text: string
    try { text = JSON.stringify(evaluate(ref, scope)) ?? "missing" } catch { text = "missing" }
    return `${ref} is ${text.length > 60 ? `${text.slice(0, 57)}...` : text}`
  })
  return values.length ? `saw ${values.join(", ")}` : "it was false"
}

type Answer = { output: Json; nodes: Record<string, { output: Json }> } | { failed: string } | { error: string }

/** Where the evaluated agent left its work: its worktree when it has one. */
function workFolder(plan: Plan, run: RunState, root: string): string {
  const owners = agentNodes(plan.def, plan.file.node).map((n) => n.worktree_of ?? n.id)
  return owners.map((id) => run.nodes[id]?.worktree?.path).find(Boolean) ?? root
}

const labelOf = (check: EvalCase["checks"][number]) => (typeof check === "string" ? check : "run" in check ? `run: ${check.run}` : `judge ${check.judge}: ${check.ask}`)

function answerOf(plan: Plan, run: RunState | undefined, events: FlowEvent[], trouble: string | undefined): Answer {
  if (!run) return { error: trouble ?? "the run did not start" }
  const nodes = Object.fromEntries(Object.entries(run.nodes).map(([id, n]) => [id, { output: n.output ?? null }]))
  const broke = (error: NodeError | undefined): Answer =>
    error && ANSWERED.has(error.code) ? { failed: error.message } : { error: error?.message ?? error?.code ?? "failed with no message" }
  const target = plan.file.node
  if (target === undefined) {
    if (run.status !== "succeeded") return trouble ? { error: trouble } : broke(run.error)
    return { output: run.outputs ?? null, nodes }
  }
  // Only the first visit asked the model: in a loop, later ones answered as in a test.
  const last = new Map<number | undefined, { status: string; output?: Json; error?: NodeError }>()
  for (const { type, data } of events) {
    if (type === "attempt_finished" && data.node === target && data.visit === 1) last.set(data.index as number | undefined, data as never)
  }
  if (!last.size) return { error: trouble ?? `the case never reached "${target}": check its inputs and the answers under nodes` }
  const bad = [...last.values()].find((a) => a.status !== "succeeded")
  if (bad) return broke(bad.error)
  const output = last.has(undefined) ? last.get(undefined)!.output ?? null : [...last.entries()].sort((a, b) => a[0]! - b[0]!).map(([, a]) => a.output ?? null)
  return { output, nodes: { ...nodes, [target]: { output } } }
}

async function attempt(plan: Plan, space: Workspace, meter: Meter, providers: (root: string) => Map<string, AgentProvider>, combo: Combo, test: EvalCase, n: number, signal?: AbortSignal): Promise<EvalAttempt> {
  const started = Date.now()
  const { file } = plan
  meter.current = tally()
  let events: FlowEvent[] = []
  let run: RunState | undefined
  // A case that hides something, or has a command to hide, starts from a repository that holds none of it.
  const sealed = file.cases.some((c) => c.at !== undefined || c.hide || runChecks(c.checks).length)
  const commands = new Map<RunCheck, Ran>()
  const pool = {
    open: (whole: boolean, repo: boolean) => space.open(combo, whole, repo, sealed ? { at: test.at, hide: test.hide } : undefined),
    close: () => {},
  }
  const done = await runCase(plan.root, file.flow, { ...test, expect: { status: "succeeded" } }, new Map([[file.flow, plan.def]]), pool, {
    providers,
    asks: (key, _node, visit) => (file.node === undefined ? !test.nodes[key] : key === file.node && visit === 1),
    done: async (root, state, all) => {
      run = state
      events = all
      if (!("output" in answerOf(plan, state, all, undefined))) return
      const where = { project: plan.root, config: plan.config, root, folder: workFolder(plan, state, root), signal }
      for (const check of runChecks(test.checks)) commands.set(check, await runCommand({ ...where, check }))
    },
    timeoutMs: 30 * 60_000,
  })
  const answer = answerOf(plan, run, events, done.trouble)
  const inputs: Json = run?.inputs ?? test.inputs

  const result: EvalAttempt = { case: test.name, model: combo.modelLabel, prompt: combo.promptLabel, n, status: "error", checks: [], ...tally(), ms: 0 }
  if ("error" in answer) result.error = answer.error
  else if ("failed" in answer) {
    result.status = "failed"
    result.error = answer.failed
    result.checks = test.checks.map((check) => ({ check: labelOf(check), ok: false, why: "there is no usable answer" }))
  } else {
    result.output = answer.output
    const scope = { output: answer.output, inputs, nodes: answer.nodes }
    // The case's own project is gone: a judge needs only a folder to stand in.
    const stand = space.open(combo, false, false)
    try {
      const unrun = [...commands.values()].find((r) => r.broken)
      if (unrun) result.error = `a command check could not run: ${unrun.why}`
      // The commands come first: after one that failed, no judge is paid for.
      const gated = [...commands.values()].some((r) => !r.ok)
      for (const check of unrun ? [] : test.checks) {
        let checked: CheckResult
        try {
          if (typeof check === "string") {
            const ok = truthy(evaluate(check, scope))
            checked = { check, ok, ...(ok ? {} : { why: saw(check, scope) }) }
          } else if ("run" in check) {
            const { ok, why } = commands.get(check)!
            checked = { check: labelOf(check), ok, ...(why ? { why } : {}) }
          } else if (gated) {
            checked = { check: labelOf(check), ok: false, why: "not asked: a command check failed" }
          } else {
            const judge = plan.judges.get(check.judge)!
            const provider = providers(stand.root).get(judge.adapter)!
            checked = { check: labelOf(check), ...(await askJudge(provider, stand.root, judge.ref, check.ask, inputs, answer.output, judge.body)) }
          }
        } catch (e) {
          // An expression that cannot read the answer says the answer is wrong; a judge that cannot answer says nothing.
          if (typeof check !== "string") { result.error = `the judge could not answer: ${(e as Error).message}`; break }
          checked = { check, ok: false, why: (e as Error).message }
        }
        result.checks.push(checked)
      }
    } finally {
      stand.remove()
    }
    if (!result.error) result.status = result.checks.every((c) => c.ok) ? "passed" : "failed"
  }
  return { ...result, ...meter.current, ms: Date.now() - started }
}

export async function runEval(plan: Plan, options: RunOptions = {}): Promise<{ result: EvalResult; path: string }> {
  const { root, config, file } = plan
  // Nothing is spent on a case that proves nothing.
  await prove(plan)
  const meter = new Meter({
    root, config, flow: file.flow, maxCost: options.maxCost, allowUnpriced: options.allowUnpriced ?? false,
    limitName: options.limitName, halted: options.halted, signal: options.signal, onSpent: options.onSpent,
    estimate: (adapter, model) => {
      const planned = plan.calls.find((c) => c.adapter === adapter && c.model === model)
      return planned?.cost === undefined ? 0 : planned.cost / (planned.calls - planned.unpriced)
    },
  })
  const made = options.providers ?? ((settings: FlowsConfig, at: string) => createProviders(settings, { root: at, env: options.env }))
  const held = new Map<string, Map<string, AgentProvider>>()
  const providers = (at: string) => {
    let found = held.get(at)
    if (!found) held.set(at, (found = new Map([...made(config, at)].map(([name, p]) => [name, meter.wrap(name, p)]))))
    return found
  }
  const result: EvalResult = {
    version: 1, name: file.name, flow: file.flow, ...(file.node === undefined ? {} : { node: file.node }), at: new Date().toISOString(),
    models: [...new Set(plan.combos.map((c) => c.modelLabel))], prompts: [...new Set(plan.combos.map((c) => c.promptLabel))], repeat: plan.repeat,
    judges: [...plan.judges.values()].map(({ adapter, ref, body, ...judge }) => judge), notes: plan.notes, hashes: plan.hashes,
    planned: plan.total, attempts: [], cost_usd: 0, unpriced_calls: 0, calls: 0,
  }
  const of = plan.repeat * file.cases.length * plan.combos.length
  const space = workspace(root, config, file, plan.def)
  let path = ""
  try {
    // Repeats last: an evaluation that is stopped has then tried every case with every model first.
    all: for (let n = 1; n <= plan.repeat; n++) {
      for (const test of file.cases) {
        for (const combo of plan.combos) {
          meter.stopped ??= options.halted?.()
          if (meter.stopped) {
            result.stopped = `${meter.stopped}. ${result.attempts.length} of ${of} case runs were done`
            break all
          }
          const done = await attempt(plan, space, meter, providers, combo, test, n, options.signal)
          Object.assign(result, meter.total)
          // A case cut short by a limit is neither passed nor failed.
          if (meter.stopped) {
            result.stopped = `${meter.stopped}. ${result.attempts.length} of ${of} case runs were done`
            break all
          }
          result.attempts.push(done)
          path = saveResult(root, result, path)
          options.onAttempt?.(done, result.attempts.length, of, path)
        }
      }
    }
    path = saveResult(root, result, path)
  } finally {
    space.close()
    await Promise.allSettled([...held.values()].flatMap((map) => [...map.values()].map((p) => p.close?.())))
  }
  return { result, path }
}
