// Evaluations started from the page: the host runs one beside its flow runs and stops it between calls.
import type { Applied } from "../run/index.ts"
import { cachedCatalog } from "../catalog/cache.ts"
import { Meter } from "./meter.ts"
import { EvalError, planEval, type Plan } from "./plan.ts"
import { claimEval, EvalBusy, markInterrupted } from "./progress.ts"
import { planHash } from "./preview.ts"
import { runEval } from "./run.ts"
import type { EvalGesture, EvalStart } from "./types.ts"

/** How long a call that is being made may still take when the host closes. */
const CLOSE_GRACE_MS = 5000

type Job = { name: string; halt?: string; abort: AbortController; done: Promise<void> }

const refused = (error: string, message: string): Applied => ({ ok: false, error, message })

export function hostedEvals(root: string, options: { log: (line: string) => void; lasting: boolean; graceMs?: number }) {
  const startedAt = Date.now()
  const { log } = options
  let current: Job | undefined
  markInterrupted(root, log)

  function refusal(plan: Plan, gesture: EvalStart): Applied | undefined {
    if (planHash(plan) !== gesture.plan) return refused("plan_changed", "What this evaluation would do or cost has changed since you saw the plan. Look at the new plan and start it again.")
    if (plan.total.unpriced_calls && !gesture.allow_unpriced) {
      return refused("unpriced_calls", `${plan.total.unpriced_calls} of the calls have no known price, so the limit cannot hold them. Start it with allow_unpriced to go on anyway.`)
    }
    const meter = new Meter({ root, config: plan.config, flow: plan.file.flow, allowUnpriced: true, estimate: () => 0 })
    for (const call of plan.calls) {
      const why = meter.refusal(call.adapter, call.model, plan.file.node ?? "")
      if (why) return refused("day_cap", `A daily cap is reached: ${why}`)
    }
  }

  function start(gesture: EvalStart): Applied {
    if (current) return refused("eval_running", new EvalBusy(current.name).message)
    let plan: Plan
    try {
      plan = planEval(root, gesture.name, { models: gesture.models, prompts: gesture.prompts, repeat: gesture.repeat, catalog: cachedCatalog(root) })
    } catch (e) {
      if (e instanceof EvalError) return refused("invalid_eval", e.message)
      throw e
    }
    const no = refusal(plan, gesture)
    if (no) return no
    const total = plan.repeat * plan.file.cases.length * plan.combos.length
    let claim: ReturnType<typeof claimEval>
    try { claim = claimEval(root, { name: gesture.name, by: "page", total, max_cost_usd: gesture.max_cost_usd }) } catch (e) {
      if (e instanceof EvalBusy) return refused("eval_running", e.message)
      throw e
    }
    const job: Job = { name: gesture.name, abort: new AbortController(), done: Promise.resolve() }
    current = job
    job.done = (async () => {
      let stopped: string | undefined
      try {
        // The gesture has left the inbox before the first call: a host that dies cannot repeat it.
        await new Promise((resolve) => setImmediate(resolve))
        const { result } = await runEval(plan, {
          maxCost: gesture.max_cost_usd, limitName: "the limit of", allowUnpriced: gesture.allow_unpriced ?? false,
          halted: () => job.halt, signal: job.abort.signal,
          onSpent: (total) => claim.update({ calls: total.calls, spent_usd: total.cost_usd, unpriced_calls: total.unpriced_calls }),
          onAttempt: (_attempt, done, _of, path) => claim.update({ done, result: path }),
        })
        stopped = result.stopped
      } catch (e) {
        stopped = `it failed: ${(e as Error).message}`
      }
      claim.finish(stopped)
      current = undefined
      log(`evaluation ${gesture.name}: ${stopped ?? "done"}`)
    })().catch((e) => { current = undefined; log(`evaluation ${gesture.name}: ${(e as Error).message}`) })
    log(`evaluation ${gesture.name}: started, up to $${gesture.max_cost_usd}`)
    return { ok: true, data: { name: gesture.name, total } }
  }

  return {
    /** `sentAt`: a start that waited for this host is not what the person asked for now. */
    apply(gesture: EvalGesture, sentAt: number): Applied {
      if (gesture.type === "eval_stop") {
        if (current?.name !== gesture.name) return refused("not_running", `The host is not running the evaluation "${gesture.name}". One started in a terminal is stopped there.`)
        current.halt ??= "stopped on request"
        return { ok: true }
      }
      if (!options.lasting) return refused("no_host", "The host that is running only carries one run and ends with it. Start openflow up, then start the evaluation again.")
      if (!(sentAt >= startedAt)) return refused("stale", "This was asked before the host started. Look at the plan and start it again.")
      return start(gesture)
    },
    async close() {
      const job = current
      if (!job) return
      job.halt ??= "the host was closed"
      const timer = setTimeout(() => job.abort.abort(), options.graceMs ?? CLOSE_GRACE_MS)
      await job.done
      clearTimeout(timer)
    },
  }
}
