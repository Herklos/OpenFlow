// The plan as the page shows it before anyone agrees, with a hash of what it depends on.
import { cachedCatalog, catalogOf } from "../catalog/cache.ts"
import { loadConfig } from "../def/index.ts"
import { prove } from "./commit/prove.ts"
import { hashOf } from "./file.ts"
import { planEval, type Plan, type PlanOptions } from "./plan.ts"
import type { EvalPlanPayload } from "../web/contract.ts"

export function planHash(plan: Plan): string {
  const catalog = cachedCatalog(plan.root)
  return hashOf({
    flow: plan.file.flow, node: plan.file.node, project: plan.file.project, hashes: plan.hashes, repeat: plan.repeat,
    combos: plan.combos.map((c) => [c.model, c.prompt]),
    judges: [...plan.judges.values()].map((j) => [j.name, j.adapter, j.ref, j.body]),
    providers: plan.config.providers,
    calls: plan.calls.map((c) => [c.adapter, c.model, c.calls, c.unpriced, c.cost, catalog?.models.find((m) => m.ref === (c.model ?? catalog.default))?.price]),
  })
}

export async function previewEval(root: string, name: string, options: PlanOptions): Promise<EvalPlanPayload> {
  const { config } = loadConfig(root)
  // As the command does: opencode is asked what its models cost; no model is called.
  if (Object.values(config.providers).some((p) => p.type === "opencode")) {
    await catalogOf(root, config, { maxAgeMs: 24 * 3_600_000, timeoutMs: 10_000 }).catch(() => undefined)
  }
  const plan = planEval(root, name, options)
  await prove(plan)
  return {
    name, flow: plan.file.flow, node: plan.file.node,
    models: [...new Set(plan.combos.map((c) => c.modelLabel))], prompts: [...new Set(plan.combos.map((c) => c.promptLabel))],
    repeat: plan.repeat, case_runs: plan.repeat * plan.file.cases.length * plan.combos.length,
    calls: plan.calls.map((c) => ({ adapter: c.adapter, model: c.model, calls: c.calls, cost_usd: c.cost ?? 0, unpriced_calls: c.unpriced })),
    total: plan.total, notes: plan.notes, hash: planHash(plan),
  }
}
