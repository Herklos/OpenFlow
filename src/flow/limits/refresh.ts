// Prices decide whether a cap can be kept, so the catalog is read when caps or opencode models are in play.
import { asksModel } from "../talk/node.ts"
import { catalogOf } from "../catalog/cache.ts"
import type { FlowsConfig, LoadedFlow } from "../types.ts"

const usesOpencode = (config: FlowsConfig, flows: LoadedFlow[]) =>
  flows.some((f) => f.def?.nodes.some((n) => asksModel(n) && config.providers[n.provider]?.type === "opencode"))

/** Nothing is started when no flow calls opencode. A failure leaves the last catalog. */
export async function refreshCatalog(root: string, config: FlowsConfig, flows: LoadedFlow[], maxAgeMs: number): Promise<void> {
  if (!usesOpencode(config, flows)) return
  await catalogOf(root, config, { maxAgeMs, timeoutMs: 15_000 }).catch(() => undefined)
}
